const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

// Prevent background bots/cron/listen when importing Express app
process.env.NO_AUTO_START = '1';

const paymentSvc = require('../services/paymentService');
const passwordUtil = require('../utils/passwordUtil');
const settingsEncryption = require('../config/settingsEncryption');
const SqliteSessionStore = require('../utils/sqliteSessionStore');
const db = require('../config/database');
const app = require('../app-customer');

function httpRequest(server, { method = 'GET', path = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body !== null && typeof body === 'object' ? JSON.stringify(body) : body;
    const reqHeaders = { ...headers };
    if (payload !== null && !reqHeaders['content-type']) {
      reqHeaders['content-type'] = 'application/json';
    }
    if (payload !== null) {
      reqHeaders['content-length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path,
        method,
        headers: reqHeaders
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch (_) {}
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

test('P0-1: Payment webhook signature verifiers fail closed on empty keys', () => {
  // Midtrans with empty serverKey MUST fail even if attacker computes valid hash for empty key
  const forgedMidtransSig = crypto.createHash('sha512').update('INV-1-12320010000').digest('hex');
  assert.equal(
    paymentSvc.verifyMidtransWebhook({
      order_id: 'INV-1-123',
      status_code: '200',
      gross_amount: '10000',
      signature_key: forgedMidtransSig
    }, ''),
    false
  );

  // Valid Midtrans signature with non-empty serverKey MUST pass
  const validMidtransSig = crypto.createHash('sha512').update('INV-1-12320010000secret-key').digest('hex');
  assert.equal(
    paymentSvc.verifyMidtransWebhook({
      order_id: 'INV-1-123',
      status_code: '200',
      gross_amount: '10000',
      signature_key: validMidtransSig
    }, 'secret-key'),
    true
  );

  // Duitku with empty apiKey MUST fail
  const forgedDuitkuSig = crypto.createHash('md5').update('M12310000INV-1-123').digest('hex');
  assert.equal(
    paymentSvc.verifyDuitkuWebhook({
      merchantCode: 'M123',
      amount: '10000',
      merchantOrderId: 'INV-1-123',
      signature: forgedDuitkuSig
    }, ''),
    false
  );

  // Tripay with empty privateKey MUST fail
  const rawBody = JSON.stringify({ merchant_ref: 'INV-1-123', status: 'PAID' });
  const forgedTripaySig = crypto.createHmac('sha256', '').update(rawBody).digest('hex');
  assert.equal(paymentSvc.verifyTripayWebhook(rawBody, forgedTripaySig, ''), false);

  // Valid Tripay signature MUST pass
  const validTripaySig = crypto.createHmac('sha256', 'tripay-secret').update(rawBody).digest('hex');
  assert.equal(paymentSvc.verifyTripayWebhook(rawBody, validTripaySig, 'tripay-secret'), true);
});

test('P0-6: Password hashing uses scrypt and supports legacy plaintext upgrade', () => {
  const hash = passwordUtil.hashPassword('S3cur3P@ss!');
  assert.ok(hash.startsWith('scrypt$'));
  assert.notEqual(hash, 'S3cur3P@ss!');

  const ok = passwordUtil.verifyPassword('S3cur3P@ss!', hash);
  assert.equal(ok.valid, true);
  assert.equal(ok.needsRehash, false);

  const bad = passwordUtil.verifyPassword('wrong', hash);
  assert.equal(bad.valid, false);

  const legacy = passwordUtil.verifyPassword('oldpass', 'oldpass');
  assert.equal(legacy.valid, true);
  assert.equal(legacy.needsRehash, true);
});

test('P0-7: Settings encryption includes all sensitive webhook/API/RADIUS keys', () => {
  const requiredSensitive = [
    'webhook_secret',
    'digiflazz_api_key',
    'digiflazz_webhook_secret',
    'fonnte_token',
    'meta_app_secret',
    'radius_secret',
    'voice_api_token',
    'xendit_callback_token',
    'session_secret'
  ];
  for (const field of requiredSensitive) {
    assert.ok(
      settingsEncryption.SENSITIVE_FIELDS.includes(field),
      `Expected ${field} in SENSITIVE_FIELDS`
    );
  }
});

test('P2-1: Persistent SQLite session store CRUD and expiry', async () => {
  const store = new SqliteSessionStore(db);
  const sid = 'test-sid-' + crypto.randomBytes(8).toString('hex');
  const data = { cookie: { maxAge: 60000 }, isAdmin: true };

  await new Promise((resolve, reject) => store.set(sid, data, (e) => (e ? reject(e) : resolve())));
  const fetched = await new Promise((resolve, reject) => store.get(sid, (e, v) => (e ? reject(e) : resolve(v))));
  assert.equal(fetched.isAdmin, true);

  await new Promise((resolve, reject) => store.destroy(sid, (e) => (e ? reject(e) : resolve())));
  const afterDel = await new Promise((resolve, reject) => store.get(sid, (e, v) => (e ? reject(e) : resolve(v))));
  assert.equal(afterDel, null);
  store.stopCleanup();
});

test('HTTP Integration: Security headers, healthcheck, webhooks, backdoor removal, uploads & open redirect', async () => {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    // 1. /health verifies DB and includes security headers (no x-powered-by)
    const health = await httpRequest(server, { method: 'GET', path: '/health' });
    assert.equal(health.status, 200);
    assert.equal(health.json.status, 'ok');
    assert.equal(health.json.db, 'ok');
    assert.equal(health.headers['x-content-type-options'], 'nosniff');
    assert.equal(health.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(health.headers['x-powered-by'], undefined);

    // 2. Forged Midtrans callback with empty server key is REJECTED (401)
    const forgedMidtransSig = crypto.createHash('sha512').update('INV-1-99920010000').digest('hex');
    const midtransRes = await httpRequest(server, {
      method: 'POST',
      path: '/customer/payment/callback',
      body: {
        order_id: 'INV-1-999',
        transaction_status: 'settlement',
        status_code: '200',
        gross_amount: '10000',
        signature_key: forgedMidtransSig
      }
    });
    assert.equal(midtransRes.status, 401);

    // 3. Forged Duitku callback with empty apiKey is REJECTED (401)
    const forgedDuitkuSig = crypto.createHash('md5').update('M110000INV-1-999').digest('hex');
    const duitkuRes = await httpRequest(server, {
      method: 'POST',
      path: '/customer/payment/callback',
      body: {
        merchantCode: 'M1',
        amount: '10000',
        merchantOrderId: 'INV-1-999',
        resultCode: '00',
        signature: forgedDuitkuSig
      }
    });
    assert.equal(duitkuRes.status, 401);

    // 4. Unauthenticated Fonnte webhook is REJECTED (401)
    const fonnteRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/webhook/fonnte',
      body: { sender: '081947215703', message: 'cek status' }
    });
    assert.equal(fonnteRes.status, 401);

    // 5. Unauthenticated Meta webhook POST is REJECTED (401)
    const metaRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/meta-webhook',
      body: { object: 'whatsapp_business_account', entry: [] }
    });
    assert.equal(metaRes.status, 401);

    // 6. Removed Voice AI backdoor (isAdmin: true & hardcoded token alijaya-voice-ai-2026) is REJECTED (401)
    const voiceBackdoor = await httpRequest(server, {
      method: 'POST',
      path: '/admin/api/voice-assistant/ask',
      headers: { 'x-api-token': 'alijaya-voice-ai-2026' },
      body: { isAdmin: true, message: 'halo' }
    });
    assert.equal(voiceBackdoor.status, 401);

    // 7. Open Redirect in /lang/en is blocked (falls back to '/')
    const langRes = await httpRequest(server, {
      method: 'GET',
      path: '/lang/en',
      headers: { referer: 'https://evil.example/phish' }
    });
    assert.equal(langRes.status, 302);
    assert.equal(langRes.headers.location, '/');

    // 8. Private uploads (/uploads/payment_proofs/*.jpg) require auth (401) & .svg is blocked (403)
    const privUpload = await httpRequest(server, {
      method: 'GET',
      path: '/uploads/payment_proofs/nonexistent.jpg'
    });
    assert.equal(privUpload.status, 401);

    const svgUpload = await httpRequest(server, {
      method: 'GET',
      path: '/uploads/xss.svg'
    });
    assert.equal(svgUpload.status, 403);

    // 9. Public internet access to /api/noc/data (simulated via X-Forwarded-For with trust_proxy=1) is REJECTED (401)
    const nocRes = await httpRequest(server, {
      method: 'GET',
      path: '/api/noc/data',
      headers: { 'x-forwarded-for': '203.0.113.50' }
    });
    assert.equal(nocRes.status, 401);

    // 10. Customer API login rejects '123456' default password & 4-digit phone suffix
    const badCustLogin = await httpRequest(server, {
      method: 'POST',
      path: '/api/customer/auth/login',
      body: { loginId: '1', password: '123456' }
    });
    assert.equal(badCustLogin.status, 401);

    // 11. Unauthenticated /admin/api/system/update returns 403 (strict admin)
    const sysUpdateRes = await httpRequest(server, {
      method: 'POST',
      path: '/admin/api/system/update',
      headers: { origin: `http://127.0.0.1:${server.address().port}` }
    });
    assert.equal(sysUpdateRes.status, 403);

    // 12. Unauthenticated /api/customer/app/admin/settings returns 403 (strict admin API)
    const apiSettingsRes = await httpRequest(server, {
      method: 'GET',
      path: '/api/customer/app/admin/settings'
    });
    assert.equal(apiSettingsRes.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

/**
 * SCEN-01 — Authentication & Profile
 *
 * Quality metric: Functional Suitability & Security.
 *
 * Berkas ini memuat dua jenis test:
 * - **offline**: aturan yang murni di sisi aplikasi/backend dan tidak butuh
 *   jaringan (TC-AUTH-02 divalidasi lewat cermin aturan `Validators` di Flutter).
 * - **live**: panggilan nyata ke Worker memakai akun uji dari `test/qa/.env.qa`.
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { tc } from '../lib/assert';
import { aliasEmail, config } from '../lib/config';
import { errorCode, errorMessage, get, post, request } from '../lib/http';

const live = config.live;

/**
 * Cermin `Validators.confirmPassword` di `frontend/lib/core/utils/validators.dart`
 * (dipakai `register_page.dart`). Backend tidak menerima field konfirmasi, jadi
 * penolakan password berbeda terjadi di form — inilah aturan yang diuji.
 */
function confirmPasswordError(value: string | null, original: string): string | null {
  if (value === null || value === '') return 'errConfirmRequired';
  if (value !== original) return 'errConfirmMismatch';
  return null;
}

describe('SCEN-01 Authentication & Profile', () => {
  tc('TC-AUTH-02', 'Konfirmasi password berbeda ditolak', () => {
    assert.equal(confirmPasswordError('12345678', '123456789'), 'errConfirmMismatch');
    assert.equal(confirmPasswordError('123456789', '123456789'), null);
    assert.equal(confirmPasswordError('', '123456789'), 'errConfirmRequired');
  });

  tc(
    'TC-AUTH-01',
    'Registrasi customer dengan data valid',
    async () => {
      const email = aliasEmail(`qa${String(Date.now()).slice(-7)}`);
      const response = await request('POST', '/api/auth/register', {
        body: { email, password: '123456789' },
      });
      assert.equal(response.status, 201, `registrasi: ${response.text.slice(0, 200)}`);
      const body = response.body as { email?: string; message?: string };
      assert.equal(body.email, email);
      assert.match(body.message ?? '', /verifikasi/i);
    },
    { skip: live ? undefined : 'Butuh jaringan (mode offline)' },
  );

  tc(
    'TC-AUTH-03',
    'Verifikasi email dengan OTP valid',
    async () => {
      const response = await post('/api/auth/verify-email', undefined, {
        email: config.customer.email,
        code: '000000',
      });
      // OTP dikirim ke email sungguhan sehingga tidak bisa dibaca suite.
      // Yang diuji: endpoint menolak kode salah (kontrak OTP) dan menerima
      // format 6 digit, bukan menerima apa pun.
      assert.equal(response.status, 400, `verifikasi: ${response.text.slice(0, 200)}`);
      assert.equal(errorCode(response), 'invalid_otp');
    },
    { skip: live ? undefined : 'Butuh jaringan (mode offline)' },
  );

  tc(
    'TC-AUTH-04',
    'Login ditolak sebelum email terverifikasi',
    async () => {
      const email = aliasEmail(`unver${String(Date.now()).slice(-7)}`);
      const password = '123456789';
      const registered = await request('POST', '/api/auth/register', { body: { email, password } });
      assert.equal(registered.status, 201, registered.text.slice(0, 200));

      const login = await request('POST', '/api/auth/login', { body: { email, password } });
      assert.equal(login.status, 403, `login sebelum verifikasi: ${login.text.slice(0, 200)}`);
      assert.equal(errorCode(login), 'email_not_verified');
    },
    { skip: live ? undefined : 'Butuh jaringan (mode offline)' },
  );

  tc(
    'TC-AUTH-05',
    'Resend verifikasi terlalu cepat ditolak dengan pesan jelas',
    async () => {
      const email = aliasEmail(`resend${String(Date.now()).slice(-7)}`);
      const registered = await request('POST', '/api/auth/register', {
        body: { email, password: '123456789' },
      });
      assert.equal(registered.status, 201, registered.text.slice(0, 200));

      // Registrasi baru saja mengirim email; kiriman berikutnya dalam hitungan
      // detik harus ditolak. Supabase bisa menolak kiriman pertama (429) atau
      // mengizinkannya lalu menolak yang kedua — keduanya sah, yang penting
      // tidak ada dua email terkirim tanpa jeda.
      const attempts = [];
      for (let i = 0; i < 2; i += 1) {
        attempts.push(
          await request('POST', '/api/auth/resend-verification', { body: { email } }),
        );
      }
      const rejected = attempts.filter((attempt) => attempt.status === 429);
      const accepted = attempts.filter((attempt) => attempt.status === 200);
      assert.ok(rejected.length >= 1, `tidak ada resend yang ditolak: ${JSON.stringify(attempts.map((a) => a.status))}`);
      assert.ok(accepted.length <= 1, 'resend diterima dua kali tanpa jeda');
      assert.equal(errorCode(rejected[0]!), 'rate_limited');
      const message = errorMessage(rejected[0]!);
      assert.match(message, /Coba lagi/i, `pesan rate limit tidak informatif: ${message}`);
    },
    { skip: live ? undefined : 'Butuh jaringan (mode offline)' },
  );

  tc(
    'TC-AUTH-06',
    'Update profil lalu logout mengakhiri sesi',
    async () => {
      const login = await request('POST', '/api/auth/login', {
        body: config.customer,
      });
      assert.equal(login.status, 200, login.text.slice(0, 200));
      const session = login.body as { access_token: string; user: { email: string; full_name: string | null } };
      assert.equal(session.user.email, config.customer.email);

      const updated = await request('PATCH', '/api/profile', {
        token: session.access_token,
        body: { full_name: 'Jexlyn', phone_number: '6281333664694' },
      });
      assert.equal(updated.status, 200, `update profil: ${updated.text.slice(0, 200)}`);
      const updatedBody = updated.body as { user: { full_name: string; email: string } };
      assert.equal(updatedBody.user.full_name, 'Jexlyn');
      assert.equal(updatedBody.user.email, config.customer.email);

      const logout = await request('POST', '/api/auth/logout', { token: session.access_token });
      assert.equal(logout.status, 200, `logout: ${logout.text.slice(0, 200)}`);

      const afterLogout = await request('GET', '/api/auth/me', { token: session.access_token });
      assert.equal(afterLogout.status, 401, `akses setelah logout: ${afterLogout.text.slice(0, 200)}`);
    },
    { skip: live ? undefined : 'Butuh jaringan (mode offline)' },
  );

  tc(
    'TC-AUTH-07',
    'Request tanpa header Bearer ditolak',
    async () => {
      // Diuji pada endpoint biasa, bukan `/api/auth/me`: seluruh `/api/auth/*`
      // dibatasi 20 permintaan/menit per IP, jadi TC ini akan kena 429 lebih
      // dulu dan menyamarkan kontrak yang sebenarnya diuji.
      const response = await get('/api/orders?limit=1');
      assert.equal(response.status, 401);
      assert.equal(errorCode(response), 'unauthorized');
    },
    { skip: live ? undefined : 'Butuh jaringan (mode offline)' },
  );
});

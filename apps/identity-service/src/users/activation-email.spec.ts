import { activationEmail, passwordReissueEmail, passwordResetEmail } from './activation-email';

describe('Servio email', () => {
  it('renders the OTP, Vietnam expiry and recovery URL in both formats', () => {
    const url = 'https://demo.example/forgot-password#challenge=abc';
    const email = passwordResetEmail(url, '012345', new Date('2026-12-28T03:12:30Z'));
    for (const body of [email.text, email.html]) {
      expect(body).toContain(url);
      expect(body).toContain('012345');
      expect(body).toContain('10:12:30');
    }
    expect(email.subject).not.toContain('012345');
  });
  it('escapes credentials and links, and omits missing links', () => {
    expect(passwordReissueEmail('https://demo.example', '<abc>').html).toContain('&lt;abc&gt;');
    expect(activationEmail('https://demo.example/activate#token=a&b').html).toContain('a&amp;b');
    expect(passwordResetEmail('', '123456', new Date()).html).not.toContain('href=');
  });
});

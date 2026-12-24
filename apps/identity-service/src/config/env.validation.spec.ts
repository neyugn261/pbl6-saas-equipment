import { PORT_VARIABLE, validateEnv } from './env.validation';

const valid = {
  IDENTITY_DATABASE_URL: 'postgresql://user:pass@localhost:5432/identity_db',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

describe('validateEnv', () => {
  it('keeps the Organization URL from .env for site manager provisioning', () => {
    const url = 'http://organization.test:3006';
    expect(validateEnv({ ...valid, ORGANIZATION_SERVICE_URL: url }).ORGANIZATION_SERVICE_URL).toBe(url);
    expect(() => validateEnv({ ...valid, ORGANIZATION_SERVICE_URL: 'file:///tmp' })).toThrow('ORGANIZATION_SERVICE_URL');
  });
  it('bounds OTP expiry and rejects weak keys or incomplete SMTP auth', () => {
    expect(validateEnv(valid).IDENTITY_OTP_TTL_SECONDS).toBe(300);
    expect(() => validateEnv({ ...valid, IDENTITY_OTP_SECRET: 'short' })).toThrow('IDENTITY_OTP_SECRET');
    expect(() => validateEnv({ ...valid, IDENTITY_OTP_TTL_SECONDS: '301' })).toThrow('IDENTITY_OTP_TTL_SECONDS');
    expect(() => validateEnv({ ...valid, SMTP_USER: 'user' })).toThrow('SMTP_USER');
    expect(() => validateEnv({ ...valid, SMTP_REQUIRE_TLS: 'maybe' })).toThrow('SMTP_REQUIRE_TLS');
  });
  it('applies defaults for optional settings', () => {
    expect(validateEnv(valid)).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3001,
      JWT_ACCESS_TTL_SECONDS: 900,
      REFRESH_TOKEN_TTL_DAYS: 7,
      BCRYPT_COST: 12,
      IDENTITY_EXPOSE_ACTIVATION_TOKEN: false,
    });
  });

  it('reads the service-specific port variable', () => {
    expect(validateEnv({ ...valid, [PORT_VARIABLE]: '4101' }).PORT).toBe(4101);
  });

  it('requires the database URL and JWT secret', () => {
    expect(() => validateEnv({})).toThrow(
      /IDENTITY_DATABASE_URL is required[\s\S]*JWT_ACCESS_SECRET is required/,
    );
  });

  it.each(['CHANGE_ME', 'short-secret'])(
    'rejects the weak secret %s',
    (secret) => {
      expect(() =>
        validateEnv({ ...valid, JWT_ACCESS_SECRET: secret }),
      ).toThrow('JWT_ACCESS_SECRET');
    },
  );

  it('allows a low bcrypt cost only in tests', () => {
    expect(() => validateEnv({ ...valid, BCRYPT_COST: '4' })).toThrow(
      'BCRYPT_COST',
    );
    expect(
      validateEnv({ ...valid, NODE_ENV: 'test', BCRYPT_COST: '4' }).BCRYPT_COST,
    ).toBe(4);
  });

  it('rejects a non-PostgreSQL database URL', () => {
    expect(() =>
      validateEnv({ ...valid, IDENTITY_DATABASE_URL: 'mysql://localhost/db' }),
    ).toThrow('postgresql://');
  });

  it('permits token exposure only outside production', () => {
    expect(
      validateEnv({
        ...valid,
        NODE_ENV: 'test',
        IDENTITY_EXPOSE_ACTIVATION_TOKEN: 'true',
      }).IDENTITY_EXPOSE_ACTIVATION_TOKEN,
    ).toBe(true);
    expect(() =>
      validateEnv({
        ...valid,
        NODE_ENV: 'production',
        IDENTITY_EXPOSE_ACTIVATION_TOKEN: 'true',
      }),
    ).toThrow('IDENTITY_EXPOSE_ACTIVATION_TOKEN');
    expect(() =>
      validateEnv({ ...valid, IDENTITY_EXPOSE_ACTIVATION_TOKEN: 'yes' }),
    ).toThrow('IDENTITY_EXPOSE_ACTIVATION_TOKEN');
  });

  it('requires complete activation mail configuration in production', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'production' })).toThrow(
      'Production Identity requires activation mail configuration',
    );
    expect(() =>
      validateEnv({
        ...valid,
        NODE_ENV: 'production',
        IDENTITY_ACTIVATION_ENCRYPTION_KEY: 'short',
        IDENTITY_ACTIVATION_URL_BASE: 'https://portal.example/activate#token=',
        SMTP_HOST: 'mailpit',
        SMTP_FROM: 'PBL6 <no-reply@pbl6.local>',
      }),
    ).toThrow('IDENTITY_ACTIVATION_ENCRYPTION_KEY');
    expect(
      validateEnv({
        ...valid,
        NODE_ENV: 'production',
        IDENTITY_ACTIVATION_ENCRYPTION_KEY: 'ab'.repeat(32),
        IDENTITY_ACTIVATION_URL_BASE: 'https://portal.example/activate#token=',
        SMTP_HOST: 'mailpit',
        SMTP_FROM: 'PBL6 <no-reply@pbl6.local>',
      }).SMTP_HOST,
    ).toBe('mailpit');
  });
});

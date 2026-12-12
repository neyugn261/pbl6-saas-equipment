import { createServer, request as httpRequest, type Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module.js';
import { validateEnv, type AppEnv } from '../src/config/env.validation.js';
import { configureGateway } from '../src/gateway.setup.js';

describe('API Gateway (e2e)', () => {
  let app: INestApplication<App>;
  let upstream: Server;
  let upstreamUrl: string;

  beforeAll(async () => {
    upstream = createServer((req, res) => {
      if (req.url === '/health') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            method: req.method,
            url: req.url,
            authorization: req.headers.authorization ?? null,
            correlationId: req.headers['x-correlation-id'] ?? null,
            idempotencyKey: req.headers['idempotency-key'] ?? null,
            body: Buffer.concat(chunks).toString(),
          }),
        );
      });
    });
    await new Promise<void>((resolve) =>
      upstream.listen(0, '127.0.0.1', resolve),
    );
    upstreamUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;

    const env: AppEnv = validateEnv({
      IDENTITY_SERVICE_URL: upstreamUrl,
      ORGANIZATION_SERVICE_URL: upstreamUrl,
      ASSET_SERVICE_URL: upstreamUrl,
      SERVICE_REQUEST_SERVICE_URL: upstreamUrl,
      WORKORDER_SERVICE_URL: upstreamUrl,
      MAINTENANCE_SERVICE_URL: upstreamUrl,
      INVENTORY_SERVICE_URL: upstreamUrl,
      NOTIFICATION_SERVICE_URL: upstreamUrl,
      CORS_ORIGINS: 'http://localhost:5173',
      LOGIN_RATE_LIMIT: '5',
      LOGIN_RATE_LIMIT_WINDOW_MS: '60000',
    });
    const config = { get: (key: keyof AppEnv) => env[key] } as ConfigService<
      AppEnv,
      true
    >;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService)
      .useValue(config)
      .compile();
    app = moduleRef.createNestApplication();
    configureGateway(app, config);
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve, reject) =>
      upstream.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it('aggregates the four M1 service health checks', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      services: {
        identity: 'up',
        organization: 'up',
        asset: 'up',
        'service-request': 'up',
      },
    });
    expect(res.headers['x-correlation-id']).toBeTruthy();
  });

  it('bounds public onboarding payloads and rate-limits anonymous submissions without trusting forwarded IPs', async () => {
    const path = '/api/organization/public/subscription-requests';
    await request(app.getHttpServer()).post(path).send({ needs: 'x'.repeat(33000) }).expect(413);
    for (let i = 0; i < 4; i++) {
      const result = await request(app.getHttpServer()).post(path).set('Idempotency-Key', 'stable-key').send({ legalName: 'Demo' }).expect(200);
      expect(result.body.idempotencyKey).toBe('stable-key');
    }
    await request(app.getHttpServer()).post(path).set('X-Forwarded-For', '192.0.2.42').send({}).expect(429);
    await request(app.getHttpServer()).get('/api/organization/public/plans').expect(200);
  });

  it('returns degraded when a required service is unavailable', async () => {
    const spy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementationOnce(async () => {
        throw new Error('unavailable');
      });
    try {
      const res = await request(app.getHttpServer()).get('/health').expect(503);
      expect(res.body.status).toBe('degraded');
      expect(Object.values(res.body.services)).toContain('down');
    } finally {
      spy.mockRestore();
    }
  });

  it('blocks direct and service-prefixed internal paths before proxying', async () => {
    for (const path of [
      '/internal/users',
      '/api/identity/internal/users',
      '/api/identity/%69nternal/users',
      '/api/assets/internal/equipment/123',
      '/api/workorders/internal/work-orders/123',
      '/api/maintenance/%69nternal/maintenance-plans/123',
      '/api/notifications/internal/recipients',
      '/api/workorders/internal/service-request-attachments/123',
      '/api/service-requests/internal/service-request-attachments/123',
    ]) {
      await request(app.getHttpServer()).get(path).expect(404);
    }
  });

  it('accepts the web origin and rejects an unrelated origin', async () => {
    const allowed = await request(app.getHttpServer())
      .options('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);
    expect(allowed.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173',
    );
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const denied = await request(app.getHttpServer())
      .options('/api/auth/login')
      .set('Origin', 'https://untrusted.example')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('permits attachment preflight and forwards Idempotency-Key through the WO route', async () => {
    const path = '/api/workorders/work-orders/10000000-0000-4000-8000-000000000001/attachment-uploads';
    const preflight = await request(app.getHttpServer()).options(path)
      .set('Origin', 'http://localhost:5173').set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,authorization,idempotency-key').expect(204);
    expect(String(preflight.headers['access-control-allow-headers']).toLowerCase()).toContain('idempotency-key');
    const key = '10000000-0000-4000-8000-000000000002';
    const response = await request(app.getHttpServer()).post(path)
      .set('Authorization', 'Bearer test-token').set('Idempotency-Key', key).send({ fileName: 'fixture.png' }).expect(200);
    expect(response.body).toMatchObject({ idempotencyKey: key, url: '/work-orders/10000000-0000-4000-8000-000000000001/attachment-uploads' });
  });

  it('proxies login with the JSON body and forwards both required headers', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login?source=web')
      .set('Authorization', 'Bearer test-token')
      .set('x-correlation-id', 'm1-correlation')
      .send({ email: 'admin@demo.local', password: 'test-password' })
      .expect(200);
    expect(res.body).toMatchObject({
      method: 'POST',
      url: '/auth/login?source=web',
      authorization: 'Bearer test-token',
      correlationId: 'm1-correlation',
    });
    expect(JSON.parse(res.body.body)).toMatchObject({
      email: 'admin@demo.local',
    });
  });

  it('proxies chunked JSON login bodies sent by the Android client', async () => {
    const port = ((app.getHttpServer() as Server).address() as AddressInfo).port;
    const payload = JSON.stringify({
      tenantCode: 'DEMO',
      email: 'technician@demo.local',
      password: 'test-password',
    });
    const response = await new Promise<{ status: number; body: string }>(
      (resolve, reject) => {
        const outgoing = httpRequest(
          `http://127.0.0.1:${port}/api/auth/login`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Transfer-Encoding': 'chunked',
            },
          },
          (incoming) => {
            const chunks: Buffer[] = [];
            incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
            incoming.on('end', () =>
              resolve({
                status: incoming.statusCode ?? 0,
                body: Buffer.concat(chunks).toString(),
              }),
            );
            incoming.on('error', reject);
          },
        );
        outgoing.on('error', reject);
        outgoing.write(payload);
        outgoing.end();
      },
    );
    expect(response.status).toBe(200);
    const echoed = JSON.parse(response.body) as { url: string; body: string };
    expect(echoed.url).toBe('/auth/login');
    expect(JSON.parse(echoed.body)).toEqual(JSON.parse(payload));
  });

  it('routes M1 contract paths to their owning services', async () => {
    const routes = [
      ['/api/identity/users?page=2', '/users?page=2'],
      [
        '/api/identity/platform/tenants/123/admins',
        '/platform/tenants/123/admins',
      ],
      ['/api/platform/tenants/123/admins', '/platform/tenants/123/admins'],
      ['/api/organization/customers', '/customers'],
      ['/api/assets/equipment', '/equipment'],
      ['/api/service-requests', '/service-requests'],
      ['/api/service-requests/123/accept', '/service-requests/123/accept'],
      [
        '/api/service-requests/123/result/attachments?page=2',
        '/service-requests/123/result/attachments?page=2',
      ],
      [
        '/api/service-requests/123/result/attachments/456/download',
        '/service-requests/123/result/attachments/456/download',
      ],
    ];
    for (const [gatewayPath, upstreamPath] of routes) {
      const res = await request(app.getHttpServer()).get(gatewayPath);
      expect([gatewayPath, res.status]).toEqual([gatewayPath, 200]);
      expect(res.body.url).toBe(upstreamPath);
      expect(res.body.correlationId).toBeTruthy();
    }
  });

  it('routes M2 Work Order, Maintenance and Estimate paths without losing headers or body', async () => {
    const routes = [
      ['/api/workorders/work-orders?mine=true', '/work-orders?mine=true'],
      ['/api/workorders/technicians/me', '/technicians/me'],
      ['/api/maintenance/maintenance-plans', '/maintenance-plans'],
      ['/api/maintenance/maintenance-tasks/123', '/maintenance-tasks/123'],
      ['/api/service-requests/123/estimates', '/service-requests/123/estimates'],
      ['/api/service-requests/estimates/123/approve', '/estimates/123/approve'],
    ];
    for (const [gatewayPath, upstreamPath] of routes) {
      const res = await request(app.getHttpServer())
        .post(gatewayPath)
        .set('Authorization', 'Bearer m2-token')
        .set('x-correlation-id', 'm2-correlation')
        .send({ note: 'test' })
        .expect(200);
      expect(res.body).toMatchObject({
        method: 'POST',
        url: upstreamPath,
        authorization: 'Bearer m2-token',
        correlationId: 'm2-correlation',
      });
      expect(JSON.parse(res.body.body)).toEqual({ note: 'test' });
    }
  });

  it('maps the public Notification inbox to its owning service', async () => {
    for (const [publicPath, servicePath] of [
      ['/api/notifications', '/notifications'],
      ['/api/notifications/unread-count', '/notifications/unread-count'],
      ['/api/notifications/123/read', '/notifications/123/read'],
    ]) {
      const res = await request(app.getHttpServer())
        .get(publicPath)
        .set('Authorization', 'Bearer notification-token')
        .expect(200);
      expect(res.body).toMatchObject({
        url: servicePath,
        authorization: 'Bearer notification-token',
      });
    }
  });

  it('returns 429 for /api/auth/login after the shared login budget', async () => {
    const server = app.getHttpServer();
    let limited = false;
    for (let index = 0; index < 6; index++) {
      const path =
        index % 2 === 0 ? '/api/auth/login' : '/api/identity/auth/login';
      const res = await request(server).post(path).send({});
      if (res.status === 429) {
        expect(res.body.code).toBe('RATE_LIMIT_EXCEEDED');
        limited = true;
        break;
      }
      expect(res.status).toBe(200);
    }
    expect(limited).toBe(true);
  });
});

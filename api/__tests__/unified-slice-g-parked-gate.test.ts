/**
 * Unified Slice G — parked landing/funnel gating + dead-mass honesty.
 * While FEATURE_LANDING_FUNNELS is off (launch default), the four parked
 * API prefixes answer 410 and the UI routes redirect; the Lead Capture
 * Kit form route shape stays live. Dead files stay deleted/unreferenced.
 */
import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { parkedGate } from '../middleware/parked-gate.js';

const PARKED_PREFIXES = [
  '/api/public/pages',
  '/api/public/funnels',
  '/api/landing-pages',
  '/api/funnels',
];

function buildApp(enabled: boolean) {
  const app = express();
  app.use(express.json());
  for (const prefix of PARKED_PREFIXES) {
    const label = prefix.includes('funnel') ? 'Funnels' : 'Landing pages';
    app.use(prefix, parkedGate(enabled, label), (_req, res) => res.json({ ok: true }));
  }
  // Lead Capture Kit shape (one segment) — must never be gated.
  app.all('/f/:publicKey', (_req, res) => res.json({ capture: true }));
  app.use('/api/capture', (_req, res) => res.json({ capture: true }));
  return app;
}

describe('parked landing/funnel gate (Slice G)', () => {
  it('410s every method on all four parked prefixes while parked', async () => {
    const app = buildApp(false);
    for (const prefix of PARKED_PREFIXES) {
      for (const method of ['get', 'post', 'put', 'delete'] as const) {
        const res = await (request(app) as any)[method](`${prefix}/anything`);
        expect(res.status, `${method.toUpperCase()} ${prefix}`).toBe(410);
        expect(res.body.error).toMatch(/not available at launch/);
      }
    }
  });

  it('passes through to the real routers when un-parked', async () => {
    const app = buildApp(true);
    for (const prefix of PARKED_PREFIXES) {
      const res = await request(app).get(`${prefix}/anything`);
      expect(res.status, prefix).toBe(200);
      expect(res.body).toEqual({ ok: true });
    }
  });

  it('never gates the Lead Capture Kit routes', async () => {
    const app = buildApp(false);
    expect((await request(app).get('/f/abc123')).status).toBe(200);
    expect((await request(app).post('/f/abc123')).status).toBe(200);
    expect((await request(app).get('/api/capture/sources')).status).toBe(200);
  });

  it('server.ts wires the gate before all four parked routers', () => {
    const server = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    for (const mount of [
      "app.use('/api/public/pages', parkedGate(FEATURES.landingFunnels",
      "app.use('/api/public/funnels', parkedGate(FEATURES.landingFunnels",
      "app.use('/api/landing-pages',  parkedGate(FEATURES.landingFunnels",
      "app.use('/api/funnels',       parkedGate(FEATURES.landingFunnels",
    ]) {
      expect(server, mount).toContain(mount);
    }
    // Capture form stays ungated.
    expect(server).toContain("app.get('/f/:publicKey', captureLimiter, formCapturePage)");
  });

  it('App.tsx redirects parked UI routes while parked', () => {
    const app = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(app).toContain('FEATURES.landingFunnels ? <PublicLandingPage /> : <Navigate to="/" replace />');
    expect(app).toContain('FEATURES.landingFunnels ? <PublicFunnelStep /> : <Navigate to="/" replace />');
    expect(app).toContain('<Navigate to="/email-marketing" replace />');
    // Automation canvas must not query the 410-ing API while parked.
    const canvas = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/email-marketing/AutomationCanvas.tsx'),
      'utf8',
    );
    expect(canvas).toContain('enabled: FEATURES.landingFunnels');
  });

  it('dead mass is deleted and unreferenced', () => {
    const root = process.cwd();
    for (const gone of [
      'api/routes/agent.routes.ts',
      'src/pages/_archived',
      'src/data/workflowNodes.ts',
      'src/components/builder/NodeInspector.tsx',
      'src/components/crm/ContactFilesTab.tsx',
    ]) {
      expect(fs.existsSync(path.join(root, gone)), gone).toBe(false);
    }
    // The live metering service behind the assistant must survive (moved out of the deleted legacy agent dir).
    expect(fs.existsSync(path.join(root, 'api/services/assistant/metering.ts'))).toBe(true);
    const scanDirs = ['src', 'api', 'infrastructure'];
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name) && !full.includes('__tests__')) {
          const text = fs.readFileSync(full, 'utf8');
          if (/workflowNodes|NodeInspector|ContactFilesTab|pages\/_archived|routes\/agent\.routes/.test(text)) {
            offenders.push(full);
          }
        }
      }
    };
    scanDirs.forEach((d) => walk(path.join(root, d)));
    expect(offenders).toEqual([]);
  });

  it('major-module empty states are clean, no onboarding clutter (Jack 2026-12-23)', () => {
    const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
    expect(read('src/pages/crm/Contacts.tsx')).not.toContain('No contacts yet');
    expect(read('src/pages/crm/Contacts.tsx')).toContain('No contacts match your search');
    expect(read('src/pages/Workflows.tsx')).not.toContain('No workflows yet');
    expect(read('src/pages/Workflows.tsx')).toContain('No workflows match your search');
    expect(read('src/pages/crm/Documents.tsx')).toContain('No documents yet');
    expect(read('src/pages/conversations/components/UnifiedInbox.tsx')).toContain(
      'Connect Gmail in channel settings',
    );
    // Documents is reachable from nav (was URL-only).
    expect(read('src/components/layout/Sidebar.tsx')).toContain(
      "{ name: 'Documents', path: '/crm/documents' }",
    );
  });
});

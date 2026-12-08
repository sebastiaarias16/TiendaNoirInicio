import fs from 'fs';
import path from 'path';
import { buildApiUrl, buildAssetUrl } from './apiConfig';

describe('Source Code & Bundle Security Auditing', () => {
  const srcDir = path.resolve(__dirname, '..');

  function getAllCodeFiles(dir, fileList = []) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        getAllCodeFiles(fullPath, fileList);
      } else if (
        (entry.name.endsWith('.js') || entry.name.endsWith('.jsx')) &&
        !entry.name.includes('.test.') &&
        !entry.name.includes('apiConfig.js') &&
        !entry.name.includes('setupTests.js')
      ) {
        fileList.push(fullPath);
      }
    }
    return fileList;
  }

  test('no source file outside apiConfig directly references process.env.REACT_APP_BACKEND_URL', () => {
    const codeFiles = getAllCodeFiles(srcDir);
    const offending = [];

    for (const filePath of codeFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      if (content.includes('REACT_APP_BACKEND_URL')) {
        offending.push(path.relative(srcDir, filePath));
      }
    }

    expect(offending).toEqual([]);
  });

  test('no source file contains insecure hardcoded localhost or loopback fallback on any port', () => {
    const codeFiles = getAllCodeFiles(srcDir);
    const offending = [];

    for (const filePath of codeFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      if (/(https?:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0):\d+/i.test(content)) {
        offending.push(path.relative(srcDir, filePath));
      }
    }

    expect(offending).toEqual([]);
  });

  test('buildApiUrl rejects undefined and null safely without generating "undefined" in URL', () => {
    expect(buildApiUrl('')).not.toContain('undefined');
    expect(buildApiUrl(null)).not.toContain('undefined');
    expect(buildApiUrl(undefined)).not.toContain('undefined');
    expect(buildApiUrl('/products')).not.toContain('undefined');
  });

  test('buildAssetUrl rejects undefined and null safely without generating "undefined" in URL', () => {
    expect(buildAssetUrl('')).toBe('');
    expect(buildAssetUrl(null)).toBe('');
    expect(buildAssetUrl(undefined)).toBe('');
  });

  test('production build bundle (if present) contains 0 localhost URLs on any port and 0 undefined URLs', () => {
    const buildJsDir = path.resolve(srcDir, '..', 'build', 'static', 'js');
    if (!fs.existsSync(buildJsDir)) {
      // Build directory not present in this test run environment, skip check
      return;
    }

    const bundleFiles = fs.readdirSync(buildJsDir).filter((f) => f.endsWith('.js') && !f.endsWith('.map'));
    for (const bundle of bundleFiles) {
      const bundleContent = fs.readFileSync(path.join(buildJsDir, bundle), 'utf8');
      expect(bundleContent).not.toMatch(/(https?:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0):\d+/i);
      expect(bundleContent).not.toMatch(/https?:\/\/[^\s"'`]*undefined/);
      expect(bundleContent).not.toMatch(/undefined\/api/);
    }
  });

  test('localhost detector pattern catches localhost and loopback URLs on any port', () => {
    const pattern = /(https?:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0):\d+/i;
    expect(pattern.test('http://localhost:3000')).toBe(true);
    expect(pattern.test('http://localhost:5000/api/orders')).toBe(true);
    expect(pattern.test('https://127.0.0.1:8080')).toBe(true);
    expect(pattern.test('0.0.0.0:4000')).toBe(true);
    expect(pattern.test('https://noir-backend.onrender.com/api')).toBe(false);
  });
});

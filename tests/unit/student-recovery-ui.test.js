import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function readSource(relativePath) {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}

describe('Student recovery & forced password change UI contracts', () => {
  it('updates login page recovery flow, 8–15 char password rules, DOB sign-in hint, and mustChangePassword redirect', () => {
    const source = readSource('src/app/(auth)/login/page.jsx');

    expect(source).toContain('Recover account');
    expect(source).not.toContain('Set up or recover account');
    expect(source).toContain('minLength={settingUp ? 8 : undefined}');
    expect(source).toContain('maxLength={settingUp ? 15 : 128}');
    expect(source).toContain('DDMMYYYY');
    expect(source).toContain('8 to 15 characters');
    expect(source).toContain('mustChangePassword');
    expect(source).toContain('/student/profile?forcePasswordChange=1');
  });

  it('guards blocked fetches on student profile during mustChangePassword, enforces 8–15 char new password, and redirects after reset', () => {
    const source = readSource('src/app/student/profile/page.jsx');

    expect(source).toContain('mustChangePassword');
    expect(source).toContain('Boolean(sessionData?.user?.mustChangePassword)');
    // Skips both useStudentSessions and student detail fetch while password change is pending
    expect(source).toMatch(/useStudentSessions\([\s\S]*?!mustChangePassword/);
    expect(source).toMatch(/if\s*\(\s*!sessionData\s*\|\|\s*!isAuthorized\s*\|\|\s*!studentId\s*\|\|\s*mustChangePassword\s*\)\s*return;/);
    expect(source).toContain('minLength={8}');
    expect(source).toContain('maxLength={15}');
    expect(source).toContain('length > 15');
    expect(source).toContain('8 to 15 characters');
    const currentPasswordInput = source.match(/<Input[\s\S]*?id="st-cur-pw"[\s\S]*?\/>/)?.[0] ?? '';
    expect(currentPasswordInput).toBeTruthy();
    expect(currentPasswordInput).not.toContain('maxLength={15}');
    expect(source).toContain('resetClientSessionCache()');
    expect(source).toContain('/student/dashboard');
  });

  it('replaces inline password dialog on admin student detail page with lazy-loaded RecoverAccountDialog', () => {
    const source = readSource('src/app/admin/students/[id]/page.jsx');

    expect(source).toContain('Recover Account');
    expect(source).not.toContain('Save Password');
    expect(source).not.toContain('passwordOpen');
    expect(source).toMatch(/lazy\(\s*\(\)\s*=>[\s\S]*?RecoverAccountDialog/);
    expect(source).toContain('<Suspense');
    expect(source).toContain('<RecoverAccountDialog');
  });

  it('wires RecoverAccountDialog to all three endpoints, enforces 8–15 char password rules and verification, and clears transient codes on close', () => {
    const source = readSource('src/components/students/RecoverAccountDialog.jsx');

    expect(source).toContain('/setup-code');
    expect(source).toContain('/setup-code/send-whatsapp');
    expect(source).toContain('/password');
    expect(source).toContain('minLength={8}');
    expect(source).toContain('maxLength={15}');
    expect(source).toContain('length > 15');
    expect(source).toContain('8 to 15 characters');
    expect(source).toContain('identityVerified');
    expect(source).toContain('required');
    // Differentiates VERIFIED vs unverified guardians
    expect(source).toContain("=== 'VERIFIED'");
    expect(source).toContain('Verify guardian link first to send via WhatsApp.');
    expect(source).toContain('Send via WhatsApp');
    // Clears generated code on close and avoids browser storage calls in executable code
    const executableCode = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    expect(source).toMatch(/function resetAllState\([\s\S]*?setIssuedResult\(null\)/);
    expect(source).toMatch(/function handleClose\([\s\S]*?resetAllState\(\)/);
    expect(executableCode).not.toMatch(/\blocalStorage\b/);
    expect(executableCode).not.toMatch(/\bsessionStorage\b/);
  });

  it('updates WhatsApp recovery copy, new-student DOB default copy, and removes legacy 12-char rules across all 5 files', () => {
    const whatsappSource = readSource('src/lib/whatsapp/ogensync.js');
    expect(whatsappSource).toContain('(8 to 15 characters)');
    expect(whatsappSource).not.toContain('at least 12');
    const recoveryMsgMatch = whatsappSource.match(/export function buildStudentRecoveryMessageText[\s\S]*?return `([^`]+)`;/);
    expect(recoveryMsgMatch?.[1]).toBeTruthy();
    expect(recoveryMsgMatch[1]).not.toContain('12');

    const newStudentSource = readSource('src/app/admin/students/new/page.jsx');
    expect(newStudentSource).toContain('Date of Birth (DDMMYYYY)');
    expect(newStudentSource).toContain('Recover Account');

    const auditedFiles = [
      'src/app/(auth)/login/page.jsx',
      'src/app/student/profile/page.jsx',
      'src/components/students/RecoverAccountDialog.jsx',
      'src/lib/whatsapp/ogensync.js',
      'src/app/admin/students/new/page.jsx',
    ];
    for (const filePath of auditedFiles) {
      const content = readSource(filePath);
      expect(content, `${filePath} should not contain '12 characters'`).not.toContain('12 characters');
      expect(content, `${filePath} should not contain 'min 12'`).not.toContain('min 12');
    }
  });
});

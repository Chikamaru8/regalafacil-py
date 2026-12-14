import { hashPassword } from '../admin/_auth.js';
import { sendEmail } from '../admin/_email.js';

function normalizePhone(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('0')) d = '595' + d.slice(1);
  return d;
}

const KNOWN_TYPO_DOMAINS = new Set([
  'vmail.com', 'gmil.com', 'gmal.com', 'gmial.com', 'gmai.com',
  'gmail.con', 'gmail.co', 'gmail.cm', 'gnail.com', 'gimail.com',
  'hotmial.com', 'hotmail.con', 'hotmai.com', 'outlok.com',
  'outlook.con', 'yaho.com', 'yahoo.con'
]);

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function emailsAreSimilar(inputEmail, storedEmail) {
  const a = String(inputEmail || '').toLowerCase().trim();
  const b = String(storedEmail || '').toLowerCase().trim();
  if (!a || !b) return false;
  if (a === b) return true;
  const [localA, domA] = a.split('@');
  const [localB, domB] = b.split('@');
  if (!localA || !localB || !domA || !domB) return false;
  // Mismo usuario antes del @ (ej: juan@gmail.com vs juan@vmail.com)
  if (localA === localB && levenshtein(domA, domB) <= 3) return true;
  // Error leve en el nombre de usuario o dominio
  if (domA === domB && levenshtein(localA, localB) <= 2) return true;
  return levenshtein(a, b) <= 3;
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'JSON inválido' }, { status: 400 });
  }

  const email = String(body?.email || '').trim().toLowerCase().slice(0, 120);
  const phone = normalizePhone(body?.phone || '');
  const newPassword = String(body?.password || '');

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json({ error: 'Ingresá un correo electrónico válido' }, { status: 400 });
  }
  if (phone.length < 8) {
    return Response.json({ error: 'Ingresá un número de WhatsApp válido' }, { status: 400 });
  }
  if (newPassword.length < 6) {
    return Response.json({ error: 'La nueva contraseña debe tener al menos 6 caracteres' }, { status: 400 });
  }

  // 1) Búsqueda exacta por correo
  let seller = await env.DB.prepare(
    'SELECT id, name, email, phone, active FROM seller WHERE lower(email) = ? LIMIT 1'
  ).bind(email).first();

  let matchedByPhoneFallback = false;

  if (!seller || normalizePhone(seller.phone) !== phone) {
    // 2) Respaldo inteligente: buscar por WhatsApp exacto y validar correo parecido (ej: @vmail vs @gmail)
    const { results } = await env.DB.prepare(
      'SELECT id, name, email, phone, active FROM seller WHERE phone IS NOT NULL AND phone != ""'
    ).all();

    const byPhone = (results || []).find(
      (s) => normalizePhone(s.phone) === phone && emailsAreSimilar(email, s.email)
    );

    if (byPhone) {
      seller = byPhone;
      matchedByPhoneFallback = true;
    } else {
      return Response.json(
        { error: 'El correo y el número de WhatsApp no coinciden con ninguna cuenta registrada' },
        { status: 404 }
      );
    }
  }

  if (Number(seller.active) === 0) {
    return Response.json(
      { error: 'Esta cuenta se encuentra inactiva. Contactá al administrador.' },
      { status: 403 }
    );
  }

  const passwordHash = await hashPassword(newPassword);
  let finalEmail = String(seller.email || '').trim().toLowerCase();
  let emailWasFixed = false;

  // Si el correo guardado tenía un error de dominio conocido (ej: @vmail.com) y el nuevo está bien escrito, lo corregimos
  if (matchedByPhoneFallback && finalEmail !== email) {
    const storedDom = finalEmail.split('@')[1] || '';
    const newDom = email.split('@')[1] || '';
    if (KNOWN_TYPO_DOMAINS.has(storedDom) && !KNOWN_TYPO_DOMAINS.has(newDom)) {
      const taken = await env.DB.prepare(
        'SELECT id FROM seller WHERE lower(email) = ? AND id != ? LIMIT 1'
      ).bind(email, seller.id).first();
      if (!taken) {
        await env.DB.prepare('UPDATE seller SET password_hash = ?, email = ? WHERE id = ?')
          .bind(passwordHash, email, seller.id)
          .run();
        finalEmail = email;
        emailWasFixed = true;
      }
    }
  }

  if (!emailWasFixed) {
    await env.DB.prepare('UPDATE seller SET password_hash = ? WHERE id = ?')
      .bind(passwordHash, seller.id)
      .run();
  }

  // Limpiar cualquier bloqueo temporal de intentos fallidos para que pueda ingresar al instante
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  try {
    await env.DB.prepare('DELETE FROM login_fail WHERE ip = ?').bind(ip).run();
  } catch {}

  const adminEmail = env.ADMIN_EMAIL || env.ALERT_EMAIL || '';
  if (adminEmail) {
    await sendEmail(env, {
      to: adminEmail,
      subject: `Cambio de contraseña: ${seller.name}`,
      html: `<p>El vendedor <strong>${seller.name}</strong> (${finalEmail}, tel: ${seller.phone}) actualizó su contraseña validando correo y WhatsApp.${emailWasFixed ? ' (Se corrigió automáticamente un error de tipeo en su correo).' : ''}</p>`
    });
  }

  const msg = emailWasFixed
    ? `Contraseña actualizada y corregimos tu correo a ${finalEmail}. Ya podés ingresar al instante.`
    : (matchedByPhoneFallback
        ? `Contraseña actualizada. Recordá ingresar con tu correo registrado: ${finalEmail}`
        : 'Contraseña actualizada. Ya podés ingresar al instante con tu nueva clave.');

  return Response.json({ ok: true, message: msg, email: finalEmail });
}
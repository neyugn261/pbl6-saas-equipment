function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function accountEmail({ title, subject, instruction, url, button, expiry, footer, temporaryPassword }: {
  title: string; subject: string; instruction: string; url: string; button: string;
  expiry: string; footer: string; temporaryPassword?: string;
}) {
  const credential = temporaryPassword ? `Mật khẩu tạm: ${temporaryPassword}` : '';

  return {
    subject,
    text: [subject, instruction, credential, url, expiry, footer].filter(Boolean).join('\n\n'),
    html: `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
</head>
<body style="margin:0;background-color:#eeefea;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#eeefea;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;border:1px solid #cdd4cb;border-top:4px solid #a74b26;border-radius:3px;background-color:#fcfcf9;color:#242e2d;font-family:'Segoe UI',Arial,sans-serif;">
          <tr>
            <td style="padding:24px 24px 28px;">
              <p style="margin:0 0 18px;color:#a74b26;font-size:20px;line-height:1.3;font-weight:700;">Servio</p>
              <h1 style="margin:0 0 10px;color:#242e2d;font-size:24px;line-height:1.25;">${title}</h1>
              <p style="margin:0 0 22px;color:#596762;font-size:15px;line-height:1.6;">${instruction}</p>
              ${temporaryPassword ? `<p style="margin:0 0 22px;padding:12px;background-color:#eeefea;font-size:14px;line-height:1.6;">Mật khẩu tạm<br><strong style="word-break:break-all;">${escapeHtml(temporaryPassword)}</strong></p>` : ''}
              <a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;border:1px solid #a74b26;border-radius:3px;background-color:#a74b26;color:#ffffff;font-size:15px;line-height:1.4;font-weight:700;text-decoration:none;">${button}</a>
              <p style="margin:14px 0 0;color:#596762;font-size:13px;line-height:1.6;">${expiry}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:15px 24px;border-top:1px solid #cdd4cb;color:#596762;font-size:13px;line-height:1.6;">${footer}</td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
  };
}

export function activationEmail(url: string) {
  return accountEmail({
    title: 'Kích hoạt tài khoản', subject: 'Kích hoạt tài khoản Servio', url,
    instruction: 'Bạn được mời sử dụng Servio. Hãy đặt mật khẩu để kích hoạt tài khoản.',
    button: 'Kích hoạt tài khoản', expiry: 'Liên kết dùng một lần và có hiệu lực trong 24 giờ.',
    footer: 'Nếu bạn không nhận ra lời mời này, bạn có thể bỏ qua email.',
  });
}

export function passwordReissueEmail(url: string, temporaryPassword: string) {
  return accountEmail({
    title: 'Cấp lại mật khẩu', subject: 'Cấp lại mật khẩu Servio', url, temporaryPassword,
    instruction: 'Mở trang đặt lại và nhập mật khẩu tạm bên dưới, sau đó chọn và xác nhận mật khẩu mới của bạn.',
    button: 'Đặt mật khẩu mới', expiry: 'Mật khẩu tạm dùng một lần trong vòng 30 phút kể từ khi cấp.',
    footer: 'Giữ riêng mật khẩu tạm. Nếu bạn không nhận ra yêu cầu này, bạn có thể bỏ qua email.',
  });
}

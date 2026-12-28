function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function accountEmail({ title, subject, instruction, url, button, expiry, footer, temporaryPassword, otp }: {
  title: string; subject: string; instruction: string; url: string; button: string;
  expiry: string; footer: string; temporaryPassword?: string; otp?: string;
}) {
  const credential = otp ? `Mã đặt lại mật khẩu của bạn: ${otp}` : temporaryPassword ? `Mật khẩu tạm: ${temporaryPassword}` : '';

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
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;border:1px solid #cdd4cb;border-top:4px solid #a74b26;border-radius:12px;background-color:#fcfcf9;color:#242e2d;font-family:'Segoe UI',Arial,sans-serif;">
          <tr>
            <td style="padding:24px 24px 28px;">
              <p style="margin:0 0 18px;color:#a74b26;font-size:20px;line-height:1.3;font-weight:700;">Servio</p>
              <h1 style="margin:0 0 10px;color:#242e2d;font-size:24px;line-height:1.25;">${title}</h1>
              <p style="margin:0 0 22px;color:#596762;font-size:15px;line-height:1.6;">${instruction}</p>
              ${otp ? `<p style="margin:0 0 20px;padding:16px;text-align:center;background-color:#eeefea;color:#242e2d;border-radius:8px;font-size:28px;font-weight:700;letter-spacing:5px;">${escapeHtml(otp)}</p>` : ''}
              ${temporaryPassword ? `<p style="margin:0 0 22px;padding:12px;background-color:#eeefea;font-size:14px;line-height:1.6;">Mật khẩu tạm<br><strong style="word-break:break-all;">${escapeHtml(temporaryPassword)}</strong></p>` : ''}
              ${url ? `<a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;border:1px solid #a74b26;border-radius:12px;background-color:#a74b26;color:#ffffff;font-size:15px;line-height:1.4;font-weight:700;text-decoration:none;">${button}</a>
              <p style="margin:16px 0 0;color:#596762;font-size:12px;line-height:1.5;word-break:break-all;">Nếu nút không mở được, hãy sao chép liên kết này vào trình duyệt.<br>${escapeHtml(url)}</p>` : ''}
              <p style="margin:14px 0 0;color:#596762;font-size:13px;line-height:1.6;">${escapeHtml(expiry)}</p>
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

export function passwordResetEmail(url: string, otp: string, expiresAt: Date) {
  const expiry = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit',
    second: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(expiresAt);
  return accountEmail({
    title: 'Đặt lại mật khẩu', subject: 'Mã đặt lại mật khẩu Servio', url, otp,
    instruction: 'Nhập mã xác nhận dưới đây trên trang đặt lại mật khẩu Servio.',
    button: 'Mở trang đặt lại mật khẩu', expiry: `Mã hết hạn lúc ${expiry} (giờ Việt Nam).`,
    footer: 'Không chia sẻ mã này. Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email.',
  });
}

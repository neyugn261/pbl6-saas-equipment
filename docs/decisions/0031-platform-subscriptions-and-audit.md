# ADR 0031 — Thuê bao Servio, số đếm và nhật ký Platform Admin

Ngày 11/12/2026. Thực hiện bản bàn giao Platform Admin V3, bổ sung ADR 0028.

## Ownership và quyền

Organization sở hữu `subscription_plans`, `subscription_periods` và audit các mutation tenant/gói/hợp đồng. Identity sở hữu audit tài khoản TenantAdmin. Asset và Identity chỉ trả aggregate cho PlatformAdmin có `tenant:read`, `PLATFORM_STAFF`; không cấp quyền chi tiết nghiệp vụ xuyên tenant. Giữ catalog role/permission hiện có; JWT forwarding theo ADR 0004, downstream kiểm tra token. Gateway tiếp tục proxy theo service, không tin header tenant do client gửi. Hai endpoint Platform directory cũ đã bị gỡ khỏi module; defense bổ sung vẫn từ chối khi controller bị đăng ký lại. API cập nhật vai trò Platform không được chọn nhân viên thường làm đối tượng.

## Kỳ thương mại khác revision pháp lý

`Tenant.plan` tiếp tục là legacy. Kỳ đã ký lưu snapshot gói, giá niêm yết/thỏa thuận, quota, tháng, BPS, tổng và MRR. Sửa catalogue không cập nhật kỳ đã ký. Không suy diễn commercial data từ hợp đồng cũ.

Khoảng `[startsOn, endsExclusive)` dùng ngày lịch VN. Cộng tháng từ ngày gốc và clamp ngày cuối tháng; hiển thị `endsExclusive - 1 ngày`. Giá VND nguyên 0–1 tỷ/tháng, 1–120 tháng, BPS 0–10000. Tính giảm và MRR half-up bằng BigInt; DB tổng/MRR bigint, API serialize về Number vì tối đa 120 tỷ, dưới giới hạn safe integer. Tổng tiền do server tính, không nhận tổng từ client.

Tất cả đường tạo/gia hạn/chấm dứt/xác nhận legacy/chọn primary khóa bản ghi tenant trong transaction trước khi đọc overlap và revision. Chọn gói còn khóa catalogue để serialize với ngừng cung cấp. Hai khoảng liền kề hợp lệ; chấm dứt giữa ngày vẫn chiếm ngày hiện tại đến ngày kế tiếp; hủy kỳ tương lai thuộc cùng số hợp đồng. Protocol bảo vệ các writer tuân thủ protocol, không phải exclusion constraint cho SQL tùy ý. Không dùng index phụ thuộc thời gian hiện tại.

Gia hạn tạo revision ngay, nhưng kỳ cũ vẫn quyết định quota/MRR đến mốc chuyển kỳ. Hợp đồng hết hạn/chấm dứt không đổi trạng thái tenant. MRR gồm tenant bị tạm khóa nhưng còn kỳ hiệu lực, là giá trị thuê bao quy đổi, không phải tiền thu. Kỳ kế tiếp liền kề đã ký loại bỏ hàng chờ cần gia hạn. Legacy chỉ được bổ sung theo thao tác xác nhận, giữ nguyên ngày pháp lý; từ chối kỳ không khớp convention tháng. Có endpoint chọn primary cho kỳ đã ký non-primary, với reason/audit/lock và kiểm tra overlap.

## Aggregate

- Identity đếm user `TENANT_STAFF` distinct theo hàng user: ACTIVE + SUSPENDED + INVITED có ACCOUNT_ACTIVATION chưa dùng, chưa hết hạn theo cùng `asOf`. Không join role để nhân số lượng; resend không thêm user. Không đếm disabled/customer/platform.
- Asset đếm instance chưa RETIRED, không có registration (legacy) hoặc registration COMPLETED/PENDING_MAINTENANCE (đã ghi nhận, còn chờ provisioning). Không đếm catalogue/staging/draft.
- Organization đếm Branch có deletedAt null, gồm ACTIVE/INACTIVE còn tồn tại; không đếm Customer Site. Không đếm Customer.
- Tối đa 100 tenant ID/batch, 2 call song song/batch, timeout 5 giây; tối đa 1000 tenant ứng viên. Lọc quota sau aggregate, trước page; vượt cap trả lỗi, không truncate. Nguồn lỗi trả null/breakdown unknown; số 0 chỉ cho count thành công. Response có asOf/readAt/coverage. Các DB đọc độc lập.
- Ngưỡng quota: dưới 80% NORMAL, từ 80% NEAR, đúng 100% AT_LIMIT, trên 100% OVER, thiếu count/quota UNKNOWN. Chỉ cảnh báo, không chặn nghiệp vụ.

## Audit và cache

Audit lưu cùng transaction mutation, whitelist trường, không raw body/PDF/OTP/password/token. Email chỉ ghi queued, không khẳng định đã giao. Không có API sửa/xóa audit. Mỗi nguồn precision timestamptz(3). Cursor chứa tuple `(occurredAt, source, auditId)`, filter và asOf, validate server. Mỗi nguồn lấy pageSize+1 sau tuple; orchestrator merge theo tuple, cursor từ bản ghi cuối đã trả. Nguồn lỗi không advance cursor. Các checkpoint PostgreSQL đã thử cùng timestamp/cùng ID ở hai nguồn và toàn bộ traversal.

Web cache nguồn nhắc việc theo account/session, TTL 60 giây, dedup Promise. Mutation Identity/Organization và logout invalidate; bỏ response stale. Read state vẫn local theo user, không đồng bộ thiết bị và không phải audit. Nhắc việc quota lấy count thật; ID theo tenant/kỳ/chỉ số/ngưỡng. Không có polling liên tục.

## Ngoài phạm vi

Không thanh toán, hóa đơn, thuế, prorate, hard quota, tự khóa/nâng gói, impersonation hoặc TenantAdmin self-subscription. Xem [API](../api/platform-administration.md) và [bàn giao](../reports/platform-admin-handoff.md) để biết phạm vi kiểm chứng, điểm còn thiếu và cách chạy.

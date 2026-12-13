/* Interactive review artifact. All state is illustrative and stays in memory. */
'use strict';

const scenarios = {
  policy: { label: '01 · Yêu cầu mới, còn hạn bảo hành', stage: 'new', warranty: 'in', assessment: true, note: 'Mở hồ sơ tự tra cứu máy và thời hạn. Bấm Bắt đầu xử lý để xem nhánh thẩm định.' },
  legacy: { label: '02 · Còn hạn, không cần thẩm định thêm', stage: 'covered', warranty: 'in', assessment: false, note: 'Hồ sơ cũ theo quy tắc hiện hành: đủ điều kiện tiếp nhận, không có form thẩm định hoặc báo giá trống.' },
  coverage: { label: '03 · Cần kết luận phạm vi bảo hành', stage: 'coverage', warranty: 'in', assessment: true, note: 'Đối chiếu nguyên nhân và điều khoản của đúng máy; không mặc định lỗi nhà sản xuất hoặc được bảo hành.' },
  excluded: { label: '04 · Còn hạn, lỗi bị loại trừ', stage: 'notcovered', warranty: 'in', assessment: true, decision: 'NOT_COVERED', reason: 'Đã kiểm tra: nước vào bo điều khiển. Điều khoản bảo hành loại trừ hư hỏng do chất lỏng.', note: 'Thời hạn vẫn còn, sự cố này cần báo giá. Bảo hành của cả thiết bị được giữ nguyên.' },
  expired: { label: '05 · Ngoài thời hạn bảo hành', stage: 'notcovered', warranty: 'out', assessment: false, note: 'Nếu đã đủ chẩn đoán thì lập báo giá; nếu chưa đủ thì khảo sát. Không có nút tiếp nhận bảo hành.' },
  noWarranty: { label: '06 · Xác nhận không kèm bảo hành', stage: 'notcovered', warranty: 'none', assessment: false, note: 'Không kèm bảo hành đã có căn cứ trong hồ sơ; thiết bị vẫn được tiếp nhận dịch vụ có báo giá.' },
  unknown: { label: '07 · Chưa đủ hồ sơ bảo hành', stage: 'need-basis', warranty: 'unknown', assessment: false, note: 'Thiếu dữ liệu không tự đồng nghĩa không bảo hành. Ưu tiên đối chiếu hoặc hỏi bổ sung trước khi chốt phương án.' },
  info: { label: '08 · Chờ khách bổ sung thông tin', stage: 'info', warranty: 'in', assessment: true, note: 'Đổi góc nhìn Đại diện khách hàng để gửi bổ sung. Quản lý không thấy dãy nút quyết định khi đang chờ.' },
  survey: { label: '09 · Cần khảo sát tại máy', stage: 'dispatch', warranty: 'in', assessment: true, inspection: true, note: 'Khảo sát là một vòng việc trong Phương án. Kết thúc khảo sát quay lại thẩm định, không đóng yêu cầu.' },
  surveyRunning: { label: '10 · Kỹ thuật viên đang khảo sát', stage: 'executing', warranty: 'in', assessment: true, inspection: true, note: 'Đổi góc nhìn Kỹ thuật viên để nộp báo cáo khảo sát; sau đó quản lý chốt phương án.' },
  surveyResult: { label: '11 · Đã có kết quả khảo sát', stage: 'inspection-result', warranty: 'in', assessment: true, inspection: false, note: 'Báo cáo khảo sát xuất hiện ngay trong bước Phương án; không hiển thị xác nhận hoàn tất yêu cầu.' },
  quote: { label: '12 · Đang lập báo giá', stage: 'quote-edit', warranty: 'out', assessment: false, note: 'Form báo giá chỉ xuất hiện tại nhánh thu phí. Xem lại nội dung trước khi gửi khách.' },
  waiting: { label: '13 · Chờ khách duyệt báo giá', stage: 'quote-wait', warranty: 'out', assessment: false, note: 'Đổi góc nhìn Đại diện khách hàng để chấp thuận hoặc từ chối. Quản lý chỉ theo dõi phiên bản đã gửi.' },
  rejected: { label: '14 · Khách từ chối báo giá', stage: 'quote-rejected', warranty: 'out', assessment: false, note: 'Hiện lý do từ chối và đường lập bản mới; không mở sẵn lại bản khách vừa từ chối để sửa đè.' },
  quoteExpired: { label: '15 · Báo giá đã hết hạn', stage: 'quote-expired', warranty: 'out', assessment: false, note: 'UX mục tiêu: tạo báo giá mới. Nhánh này cần bổ sung xử lý hết hạn ở backend trước khi đưa vào vận hành.' },
  dispatch: { label: '16 · Đã chốt phương án, cần điều phối', stage: 'dispatch', warranty: 'in', assessment: true, decision: 'COVERED', note: 'Một biểu mẫu cho tạo lệnh và phân công. Chưa chọn được người thì tạo lệnh trước là lựa chọn phụ.' },
  approved: { label: '17 · Khách đã duyệt chi phí', stage: 'dispatch', warranty: 'out', assessment: false, quoteApproved: true, note: 'Khách duyệt xong đi thẳng đến điều phối; không cần nút Tiếp nhận thêm lần nữa.' },
  created: { label: '18 · Đã có lệnh, chưa giao kỹ thuật viên', stage: 'created', warranty: 'in', assessment: true, note: 'Lệnh đã tồn tại: chỉ phân công, không hiện nút tạo lệnh thứ hai.' },
  assigned: { label: '19 · Chờ kỹ thuật viên nhận việc', stage: 'assigned', warranty: 'in', assessment: true, note: 'Đổi góc nhìn Kỹ thuật viên để Nhận việc hoặc Từ chối. Quản lý có thể theo dõi và đổi người theo quyền.' },
  techRejected: { label: '20 · Kỹ thuật viên từ chối việc', stage: 'created', warranty: 'in', assessment: true, technicianRejected: true, note: 'Lý do từ chối nằm trước form phân công lại; không tạo WO mới.' },
  executing: { label: '21 · Đang thực hiện công việc', stage: 'executing', warranty: 'in', assessment: true, note: 'Quản lý theo dõi, kỹ thuật viên thực hiện. Chỉ mở checklist, báo cáo và phụ tùng khi có liên quan.' },
  hold: { label: '22 · Tạm dừng, chờ phụ tùng', stage: 'hold', warranty: 'in', assessment: true, note: 'Hiện lý do và bên cần tháo gỡ. Các thao tác xuất/nhận kho nằm trong workspace kho.' },
  inventoryHold: { label: '23 · Giao dịch cấp phụ tùng chưa rõ kết quả', stage: 'executing', warranty: 'in', assessment: true, inventoryHold: true, note: 'WO đang bị giữ bởi giao dịch kho chưa đối soát. Không cho gửi hoàn tất mới hoặc tự giải phóng giữ.' },
  result: { label: '24 · Xử lý xong, chờ khách xác nhận', stage: 'result', warranty: 'in', assessment: true, outcome: 'RESOLVED', note: 'Đổi góc nhìn Đại diện khách hàng để xác nhận kết quả hoặc yêu cầu xử lý tiếp.' },
  partial: { label: '25 · Chỉ xử lý được một phần', stage: 'result', warranty: 'in', assessment: true, outcome: 'PARTIALLY_RESOLVED', report: 'Đã thay cảm biến và máy đã làm lạnh trở lại. Chưa xác minh được độ ổn định khi chạy đủ tải; phần kiểm tra này còn cần tiếp tục.', note: 'Phần chưa xử lý được đặt trước quyết định của khách. Không gọi toàn bộ yêu cầu đã hoàn tất.' },
  unresolved: { label: '26 · Chưa xử lý được sự cố', stage: 'followup', warranty: 'in', assessment: true, outcome: 'UNRESOLVED', note: 'WO kết thúc nhưng SR còn mở; quản lý xem kết quả trước rồi quyết định phương án tiếp theo.' },
  closed: { label: '27 · Hồ sơ đã kết thúc', stage: 'closed', warranty: 'in', assessment: true, outcome: 'RESOLVED', note: 'Bản đọc kết quả và xác nhận. Không còn form thẩm định, báo giá nháp hay nút điều phối.' },
  outage: { label: '28 · Không tải được bảo hành', stage: 'new', warranty: 'unavailable', assessment: true, note: 'Lỗi nguồn dữ liệu không được hiển thị thành không có bảo hành. Hiện Thử lại tại đúng mục lỗi.' },
};

const $ = (selector, root = document) => root.querySelector(selector);
const main = $('#main');
const dialog = $('#dialog');
const scenarioSelect = $('#scenario');
const roleSelect = $('#role');
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let currentScenario = 'policy';
let role = 'manager';
let state;
let toastTimer;
let dialogAction;
let lastFocus;

const defaults = {
  reason: '', decision: '', inspection: false, quoteApproved: false,
  revision: 1, quoteTotal: '1.150.000', quoteQuantity: 1, technician: 'Phạm Văn Hùng',
  quoteScope: 'Kiểm tra lỗi E04, thay cảm biến nhiệt CT-04 và chạy thử thiết bị.',
  quoteValidUntil: '2026-12-20', scheduleStart: '2026-12-12T09:00', scheduleEnd: '2026-12-12T10:30',
  checklist: false, outcome: 'RESOLVED', branch: 'Đà Nẵng',
  infoQuestion: 'Vui lòng gửi thời điểm phát sinh lỗi, ảnh màn hình báo mã E04 và cho biết máy có bị ngắt điện trước khi lỗi xuất hiện không.',
  response: '', holdReason: 'Đang chờ kho cấp cảm biến nhiệt để tiếp tục kiểm tra.',
  completedSurvey: false, report: 'Đã kiểm tra hệ thống, xử lý bộ phận gây lỗi và chạy thử ổn định. Thiết bị không còn hiển thị mã E04.',
  orderNo: 'WO-261211-008', nextStep: '', uncertain: false,
};

function resetScenario(key, keepRole = false) {
  clearTimeout(toastTimer);
  $('#toast').hidden = true;
  currentScenario = Object.hasOwn(scenarios, key) ? key : 'policy';
  state = { ...defaults, ...scenarios[currentScenario], history: ['Khách hàng gửi yêu cầu dịch vụ'] };
  if (!keepRole) role = 'manager';
  scenarioSelect.value = currentScenario;
  roleSelect.value = role;
  location.hash = `case=${currentScenario}`;
  render();
}

function badge(text, tone = '') { return `<span class="badge ${tone}">${text}</span>`; }
function button(text, action, style = 'primary', extra = '') {
  return `<button type="button" class="${style}" data-action="${action}" ${extra}>${text}${style === 'primary' ? '<span class="arrow" aria-hidden="true">→</span>' : ''}</button>`;
}
function previewDate(value, withTime = false) {
  const [date, time] = String(value).split('T');
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}${withTime && time ? ', ' + time : ''}`;
}
function callout(title, text = '', tone = '') {
  return `<div class="callout ${tone}"><strong>${title}</strong>${text ? `<p>${text}</p>` : ''}</div>`;
}
function owner() { return role === 'manager' ? 'Quản lý dịch vụ · Đà Nẵng' : role === 'customer' ? 'Đại diện Công ty An Phú' : 'Phạm Văn Hùng · Kỹ thuật viên'; }
function task(title, description, content = '', actions = '', tone = '') {
  return `<section class="card task ${tone}" aria-labelledby="task-title"><div class="task-top"><span class="task-label">${role === 'manager' ? 'Việc tiếp theo' : role === 'customer' ? 'Yêu cầu của bạn' : 'Công việc của bạn'}</span><span class="owner">${owner()}</span></div><h2 id="task-title" tabindex="-1">${title}</h2><p class="task-lead">${description}</p>${content}${actions ? `<div class="action-row">${actions}</div>` : ''}</section>`;
}
function menu(extraItems = []) {
  const items = [...extraItems];
  if (role === 'manager' && ['new','coverage','covered','notcovered','need-basis'].includes(state.stage)) {
    if(state.stage!=='new') items.push(['Yêu cầu khách bổ sung', 'request-info']);
    if (['coverage','covered','notcovered'].includes(state.stage)) items.push(['Lên lịch khảo sát', 'survey-plan']);
    if (state.stage !== 'new' && state.warranty !== 'unknown') items.push(['Đối chiếu lại bảo hành', 'warranty-info']);
    items.push(['Từ chối tiếp nhận', 'reject-request', true], ['Hủy yêu cầu', 'cancel-request', true]);
  }
  if (role === 'manager' && ['quote-edit','quote-review','quote-wait','quote-rejected','quote-expired','dispatch'].includes(state.stage)) items.push(['Dừng yêu cầu', 'cancel-request', true]);
  if (role === 'manager' && state.stage==='created') items.push(['Hủy lệnh công việc','cancel-order',true]);
  if (!items.length) return '';
  return `<details class="menu"><summary>Thao tác khác ···</summary><div class="menu-popover">${items.map(([label, action, danger]) => button(label, action, danger ? 'danger-text' : '')).join('')}</div></details>`;
}
function stageNumber() {
  if(['cancelled','rejected'].includes(state.stage))return state.endedAtStage ?? 0;
  if (state.stage === 'new' || state.stage === 'need-basis') return state.stage === 'new' ? 0 : 1;
  if (state.inspection) return 1;
  if (['coverage','covered','notcovered','info','inspection-result','quote-edit','quote-review','quote-wait','quote-rejected','quote-expired','followup'].includes(state.stage)) return 1;
  if (['dispatch','created','assigned'].includes(state.stage)) return 2;
  if (['result','closed','cancelled','rejected'].includes(state.stage)) return 4;
  return 3;
}
function statusText() {
  const map = { new:'Yêu cầu mới', coverage:'Đang xem xét', covered:'Đủ điều kiện tiếp nhận', notcovered:'Cần thống nhất chi phí', 'need-basis':'Cần bổ sung căn cứ', info:'Chờ thông tin từ khách', 'inspection-result':'Đã có kết quả khảo sát', 'quote-edit':'Đang lập báo giá', 'quote-review':'Đang lập báo giá', 'quote-wait':'Chờ khách duyệt chi phí', 'quote-rejected':'Khách từ chối báo giá', 'quote-expired':'Báo giá hết hiệu lực', dispatch:state.inspection?'Cần điều phối khảo sát':'Cần điều phối', created:'Lệnh chờ phân công', assigned:'Chờ kỹ thuật viên nhận', 'accepted-job':'Kỹ thuật viên đã nhận', travelling:'Đang di chuyển', executing:state.inspection?'Đang khảo sát':'Đang thực hiện', hold:'Công việc tạm dừng', result:state.outcome==='PARTIALLY_RESOLVED'?'Xử lý một phần, chờ phản hồi':'Chờ khách xác nhận kết quả', followup:'Cần xử lý tiếp', closed:'Đã kết thúc', cancelled:'Đã hủy', rejected:'Đã từ chối' };
  return map[state.stage] || 'Đang xem xét';
}
function warrantyInfo() {
  return {
    in: {label:'Còn thời hạn bảo hành', tone:'', date:'Đến 30/06/2027', detail:'Đã tra cứu theo hồ sơ của thiết bị. Phạm vi áp dụng cho sự cố được xác định riêng.'},
    out: {label:'Ngoài thời hạn bảo hành', tone:'amber', date:'Đã kết thúc ngày 30/06/2026', detail:'Khách cần chấp thuận báo giá trước khi thực hiện sửa chữa.'},
    none: {label:'Không kèm bảo hành', tone:'gray', date:'Theo hồ sơ bàn giao đã xác nhận', detail:'Đã có căn cứ về quyền lợi của máy; vẫn có thể yêu cầu dịch vụ sửa chữa.'},
    unknown: {label:'Chưa đủ hồ sơ bảo hành', tone:'amber', date:'Chưa có kết luận đã xác minh', detail:'Cần đối chiếu chứng từ và cam kết của máy. Thiếu dữ liệu chưa là kết luận không được bảo hành.'},
    unavailable: {label:'Chưa kiểm tra được', tone:'red', date:'Nguồn bảo hành chưa phản hồi', detail:'Có thể xem sự cố. Cần tải lại dữ liệu để quyết định đúng phương án.'},
  }[state.warranty];
}
function equipment() {
  const w = warrantyInfo();
  const decided = state.decision === 'COVERED' || (state.stage === 'covered' && !state.assessment);
  return `<aside class="aside"><section class="card equipment-card"><div class="eyebrow">Thiết bị cần phục vụ</div><div class="machine-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M5 9h14M9 5h6M9 13h6M9 17h6"/></svg></div><h3>Máy làm lạnh nước công nghiệp</h3><p class="machine-subtitle">Sakura CW-5000 · TB-DN-024</p><dl class="facts"><div><dt>Số serial</dt><dd>SKR-5000-02416</dd></div><div><dt>Khách hàng</dt><dd>Công ty An Phú</dd></div><div><dt>Cơ sở</dt><dd>Xưởng Hòa Khánh</dd></div><div><dt>Vị trí</dt><dd>Phòng máy · Tầng 1</dd></div><div><dt>Chi nhánh phục vụ</dt><dd>Đà Nẵng</dd></div></dl><div class="warranty-box"><h4>Thời hạn của thiết bị</h4>${badge(w.label,w.tone)}<p>${w.date}</p><p>${w.detail}</p>${state.warranty !== 'unavailable' ? '<p class="hint">Tra cứu minh họa · 11/12/2026, 09:15</p>' : button('Thử lại','retry-warranty','text-button')}${decided ? '<div class="small-rule"></div><h4>Kết luận cho sự cố</h4>'+badge('Được bảo hành') : state.decision === 'NOT_COVERED' ? '<div class="small-rule"></div><h4>Kết luận cho sự cố</h4>'+badge('Không thuộc phạm vi bảo hành','amber') : ''}</div><div class="small-rule"></div><button class="reference-toggle" data-action="equipment-info">Mở hồ sơ và điều khoản của máy ↗</button></section><p class="aside-note"><span>↳</span>Nội dung xử lý được mở theo tình huống của hồ sơ. Các thông tin còn lại có thể xem khi cần.</p></aside>`;
}
function issueCard() {
  return `<section class="card issue"><div class="issue-label"><span>Sự cố khách hàng báo</span><span>11/12/2026 · 08:42</span></div><p>Máy báo lỗi E04 sau khoảng 15 phút vận hành, không làm lạnh ổn định. Đã tắt máy và khởi động lại nhưng vẫn gặp lỗi.</p><div class="issue-footer"><span>Người liên hệ: Lê Thị Lan</span><span>Điện thoại: 0900 000 024 <span class="optional">(minh họa)</span></span><span>Tại xưởng Hòa Khánh</span></div></section>`;
}
function folds() {
  const customer = role === 'customer';
  const history = state.history.map((item,i) => `<li>${escapeHtml(item)}<time>${i === 0 ? '11/12/2026 · 08:42' : 'Trong phiên bản mẫu'}</time></li>`).join('');
  return `<details class="card fold" ${state.stage === 'info' || state.response ? 'open' : ''}><summary>Trao đổi ${state.response?'<span class="fold-summary">1 phản hồi mới</span>':'<span class="fold-summary">Thông tin bổ sung & liên hệ</span>'}</summary><div class="fold-content">${state.stage === 'info' ? `<p><strong>Thông tin cần bổ sung:</strong> ${escapeHtml(state.infoQuestion)}</p>` : ''}${state.response?`<p><strong>${customer?'Bạn':'Khách hàng'}:</strong> ${escapeHtml(state.response)}</p>`:'<p>Chưa có trao đổi bổ sung. Mô tả ban đầu luôn hiển thị ở đầu trang.</p>'}${state.stage !== 'info' && !['closed','cancelled','rejected'].includes(state.stage)?button('Viết trao đổi','write-comment','text-button'):''}</div></details><details class="card fold"><summary>Lịch sử hồ sơ<span class="fold-summary">${state.history.length} sự kiện</span></summary><div class="fold-content"><ol class="history">${history}</ol></div></details>`;
}
function terms() {
  return `<details class="terms"><summary>Điều khoản bảo hành đã áp dụng cho máy</summary><p><strong>Chính sách bàn giao · Phiên bản 2.</strong> Bảo hành lỗi sản xuất và linh kiện theo phạm vi đã giao. Loại trừ hư hỏng do chất lỏng, sử dụng sai hướng dẫn và tai nạn. Sử dụng điều khoản đã áp dụng cho thiết bị này.</p></details>`;
}
function needBasisLink() { return button('Chưa đủ căn cứ để quyết định','need-basis-options','text-button'); }
function assessmentForm() {
  const outside = state.warranty !== 'in';
  return `<form id="assessment-form" class="form-stack"><label for="cause">Nguyên nhân đã xác minh<select id="cause" name="cause" required><option value="">Chọn sau khi đã kiểm tra</option><option value="factory">Lỗi linh kiện / sản xuất</option><option value="liquid">Chất lỏng xâm nhập</option><option value="misuse">Sử dụng sai hướng dẫn</option><option value="wear">Hao mòn trong sử dụng</option></select></label><fieldset class="radio-cards"><legend>Kết luận cho sự cố này</legend>${!outside?'<label class="radio-card"><input type="radio" name="decision" value="COVERED" required><span>Được bảo hành<small>Còn hạn và nguyên nhân thuộc phạm vi.</small></span></label>':''}<label class="radio-card"><input type="radio" name="decision" value="NOT_COVERED" required ${outside?'checked':''}><span>Không thuộc bảo hành<small>${outside?'Do thời hạn / cam kết đã xác nhận.':'Nêu căn cứ loại trừ cụ thể.'}</small></span></label></fieldset><label for="assessment-reason">Căn cứ / nội dung đã kiểm tra<textarea id="assessment-reason" name="reason" required placeholder="Ghi kết quả kiểm tra giúp giải thích quyết định với khách hàng…"></textarea></label><div id="assessment-error" class="inline-error" role="alert"></div><div class="action-row"><button type="submit" class="primary">Lưu kết luận <span class="arrow" aria-hidden="true">→</span></button>${needBasisLink()}${menu()}</div></form>`;
}
function quoteTable(editable = false) {
  const partTotal = new Intl.NumberFormat('vi-VN').format(state.quoteQuantity * 850000);
  return `<div class="wide-table"><table class="quote-table"><thead><tr><th>Hạng mục</th><th>Số lượng</th><th>Đơn giá</th><th>Thành tiền</th></tr></thead><tbody><tr><td>Cảm biến nhiệt CT-04<small>Phụ tùng · Giá chuẩn danh mục</small></td><td>${editable?`<input aria-label="Số lượng cảm biến" name="quantity" type="number" min="1" max="50" value="${state.quoteQuantity}" required>`:state.quoteQuantity+' cái'}</td><td>850.000 ₫</td><td id="part-total">${partTotal} ₫</td></tr><tr><td>Kiểm tra, thay thế và chạy thử<small>Nhân công</small></td><td>1 công</td><td>300.000 ₫</td><td>300.000 ₫</td></tr></tbody></table></div><div class="quote-total"><span>Tổng chi phí dự kiến</span><strong id="quote-total">${escapeHtml(state.quoteTotal)} ₫</strong></div>`;
}
function dispatchForm() {
  const hasOrder = state.stage === 'created' || state.existingOrder;
  return `<form class="form-stack" id="dispatch-form"><div class="field"><span>Nội dung công việc</span><span class="read-value">${state.inspection?'Khảo sát lỗi E04 và xác minh nguyên nhân':'Xử lý lỗi E04 theo phạm vi đã thống nhất'}</span></div><div class="field"><span>Địa điểm phục vụ</span><span class="read-value">Xưởng Hòa Khánh · Phòng máy tầng 1 · Đà Nẵng</span></div><label for="technician">Kỹ thuật viên cùng chi nhánh<select name="technician" id="technician" required><option value="">Chọn kỹ thuật viên</option><option value="Phạm Văn Hùng">Phạm Văn Hùng · Điện lạnh · Sẵn sàng</option><option value="Nguyễn Thị Mai">Nguyễn Thị Mai · Điện lạnh · Đang bận</option></select></label><div id="schedule-note" class="hint" hidden></div><div class="field-grid"><label for="start">Bắt đầu dự kiến<input id="start" name="start" type="datetime-local" value="${escapeHtml(state.scheduleStart)}" required></label><label for="end">Kết thúc dự kiến<input id="end" name="end" type="datetime-local" value="${escapeHtml(state.scheduleEnd)}" required></label></div><p class="hint">Giờ Việt Nam · Có thể xem các công việc đang được giao trước khi chọn khoảng hẹn.</p><div class="action-row"><button type="submit" class="primary">${hasOrder?'Xác nhận phân công':'Tạo lệnh & phân công'} <span class="arrow" aria-hidden="true">→</span></button>${hasOrder?'':button('Chưa chọn được người','create-unassigned','text-button')}${menu()}</div></form>`;
}
function jobFacts() {
  return `<div class="status-box"><div class="job-row"><div><strong>${state.orderNo} · ${state.inspection?'Khảo sát tại máy':'Sửa chữa thiết bị'}</strong><small>${state.inspection?'Kết quả sẽ được dùng để chốt phương án.':'Theo phạm vi bảo hành / chi phí đã thống nhất.'}</small></div>${badge(state.inspection?'Khảo sát':'Lệnh sửa chữa','blue')}</div><div class="job-row"><span class="avatar" aria-hidden="true">${escapeHtml(state.technician.split(' ').slice(-2).map(s=>s[0]).join(''))}</span><div><strong>${escapeHtml(state.technician)}</strong><small>Chi nhánh Đà Nẵng · ${previewDate(state.scheduleStart, true)} → ${previewDate(state.scheduleEnd, true)}</small></div></div><div class="job-row"><div><strong>Địa điểm phục vụ</strong><small>Xưởng Hòa Khánh · Phòng máy tầng 1</small></div></div></div>`;
}
function resultContent() {
  const partial = state.outcome === 'PARTIALLY_RESOLVED';
  return `<div class="status-box"><h3>${partial?'Đã xử lý phần lỗi cảm biến':'Đã xử lý lỗi và chạy thử'}</h3><p>${escapeHtml(state.report)}</p></div>${partial?callout('Phần còn lại cần xử lý','Máy đã hoạt động nhưng cần kiểm tra thêm độ ổn định khi vận hành đủ tải. Kỹ thuật viên chưa xác nhận xử lý toàn bộ.','amber'):''}<p class="summary-line">${state.quoteApproved?'Chi phí đã được chấp thuận: '+escapeHtml(state.quoteTotal)+' ₫ · Phiên bản '+state.revision:'Căn cứ xử lý: thuộc phạm vi bảo hành đã xác nhận.'}</p><details class="terms"><summary>Tài liệu kết quả được phép xem</summary><p>Ảnh kiểm tra và nội dung báo cáo đã được công bố cho khách. Tệp nội bộ không xuất hiện ở đây.</p></details>`;
}

function managerTask() {
  switch (state.stage) {
    case 'new':
      if (state.warranty === 'unavailable') return task('Cần kiểm tra được hồ sơ bảo hành','Mô tả sự cố và nhận diện thiết bị đã tải. Nguồn bảo hành chưa phản hồi nên chưa thể xác định phương án.',callout('Chưa có kết quả tra cứu','Tình trạng này không đồng nghĩa thiết bị không có bảo hành.','amber'),button('Thử lại tra cứu','retry-warranty'), 'warning');
      return task('Bắt đầu xem xét yêu cầu','Thông tin thiết bị và thời hạn bảo hành đã được tra cứu. Đọc sự cố, sau đó bắt đầu để xác định phương án phù hợp.',callout('Thiết bị còn thời hạn bảo hành','Cần đối chiếu nguyên nhân sự cố với điều khoản của máy trước khi xác nhận.'),button('Bắt đầu xử lý','begin')+menu());
    case 'coverage':
      return task(state.warranty === 'in'?'Xác định sự cố có được bảo hành':'Ghi nhận căn cứ xử lý ngoài bảo hành','Chỉ chọn nguyên nhân đã xác minh. Nếu chưa đủ dữ kiện, yêu cầu bổ sung hoặc khảo sát trước.',terms()+assessmentForm());
    case 'covered':
      return task('Tiếp nhận xử lý theo bảo hành','Phương án bảo hành đã đủ điều kiện. Tiếp nhận yêu cầu rồi chọn người và lịch thực hiện.',callout('Sự cố được bảo hành',escapeHtml(state.reason || 'Theo kết quả kiểm tra và quy tắc bảo hành đã ghi nhận cho hồ sơ.')),button('Tiếp nhận & xếp lịch','accept')+menu());
    case 'notcovered':
      return task('Thống nhất phạm vi và chi phí',state.warranty==='in'?'Thiết bị vẫn còn hạn; sự cố này không thuộc phạm vi bảo hành. Nếu đã đủ chẩn đoán, lập báo giá gửi khách.':'Chưa thể bắt đầu sửa chữa có thu phí trước khi khách chấp thuận báo giá.',callout(state.warranty==='in'?'Lý do không áp dụng bảo hành':state.warranty==='out'?'Ngoài thời hạn bảo hành':'Không kèm bảo hành',escapeHtml(state.reason || (state.warranty==='out'?'Bảo hành kết thúc ngày 30/06/2026.':'Đã xác nhận theo hồ sơ bàn giao của thiết bị.')),'amber'),button('Lập báo giá','quote-new')+needBasisLink()+menu());
    case 'need-basis':
      return task('Bổ sung căn cứ trước khi chốt phương án','Hồ sơ chưa đủ để kết luận bảo hành hoặc chi phí. Chọn cách lấy thông tin phù hợp.',callout('Chưa có kết luận bảo hành','Đối chiếu cam kết bên bán, chứng từ bàn giao hoặc dữ liệu khách cung cấp.','amber'),button('Yêu cầu bổ sung thông tin','request-info')+button('Đối chiếu hồ sơ máy','equipment-info','text-button')+menu(), 'warning');
    case 'info':
      return task('Đang chờ khách bổ sung','Khách hàng sẽ thấy đúng câu hỏi này trong hồ sơ của họ. Khi có phản hồi, yêu cầu trở lại bước xem xét.',callout('Thông tin đã yêu cầu',escapeHtml(state.infoQuestion),'neutral')+'<span class="wait-indicator">Bên cần phản hồi: Đại diện Công ty An Phú</span>', '', 'wait');
    case 'inspection-result':
      return task('Đã có kết quả khảo sát','Xem kết quả kỹ thuật để thẩm định bảo hành và xác định công việc cần làm.',callout('Khảo sát không phải hoàn tất sửa chữa','Kỹ thuật viên phát hiện cảm biến nhiệt hoạt động không ổn định. Cần xác định phạm vi và thay cảm biến theo phương án được chấp thuận.')+'<p class="summary-line">Báo cáo khảo sát · '+state.orderNo+' · '+escapeHtml(state.technician)+'</p>',button('Xem kết quả & chốt phương án','review-survey')+menu());
    case 'quote-edit':
      return task('Lập báo giá sửa chữa','Nhập công việc cần thực hiện. Khách sẽ được xem phạm vi và tổng chi phí trước khi quyết định.',`<form id="quote-form" class="form-stack"><div class="stage-subheading">Bản nháp · Phiên bản ${state.revision}</div><label>Phạm vi công việc<textarea name="scope" required>${escapeHtml(state.quoteScope)}</textarea></label>${quoteTable(true)}<label for="valid-until">Hiệu lực đến ngày<input id="valid-until" name="validUntil" type="date" value="${escapeHtml(state.quoteValidUntil)}" required></label><p class="hint">Phụ tùng dùng giá chuẩn từ danh mục. Chấp thuận báo giá chưa làm phát sinh xuất kho.</p><div class="action-row"><button class="primary" type="submit">Xem lại trước khi gửi <span class="arrow" aria-hidden="true">→</span></button>${button('Lưu bản nháp','save-draft','text-button')}${menu()}</div></form>`);
    case 'quote-review':
      return task('Kiểm tra báo giá sẽ gửi khách','Nội dung và chi phí dưới đây sẽ được gửi cho người đại diện của khách hàng.',`<p class="stage-subheading">Phiên bản ${state.revision} · Có hiệu lực đến ${previewDate(state.quoteValidUntil)}</p><p>${escapeHtml(state.quoteScope || 'Kiểm tra lỗi E04, thay cảm biến nhiệt CT-04 và chạy thử thiết bị.')}</p>${quoteTable()}`,button('Gửi báo giá cho khách','send-quote')+button('Quay lại chỉnh sửa','quote-edit','text-button'));
    case 'quote-wait':
      return task('Chờ khách chấp thuận báo giá','Báo giá đã gửi. Phương án sửa chữa sẽ chuyển tới điều phối sau khi khách đồng ý.',`<p class="stage-subheading">Phiên bản ${state.revision} · Hiệu lực đến ${previewDate(state.quoteValidUntil)}</p>${quoteTable()}<p class="wait-indicator">Đang chờ Lê Thị Lan · Đại diện khách hàng</p>`,menu([['Lập phiên bản báo giá mới','revise-quote']]),'wait');
    case 'quote-rejected':
      return task('Khách đề nghị xem lại báo giá','Đọc lý do và trao đổi lại phạm vi trước khi gửi bản mới.',callout('Lý do từ chối',escapeHtml(state.quoteRejectReason || 'Chi phí hiện vượt ngân sách. Mong bộ phận dịch vụ xem lại phương án. Lê Thị Lan · Đại diện khách hàng'),'amber')+`<p class="summary-line">Phiên bản ${state.revision} đã từ chối · ${escapeHtml(state.quoteTotal)} ₫</p>`,button('Lập báo giá mới','revise-quote')+menu(),'warning');
    case 'quote-expired':
      return task('Cần gửi báo giá còn hiệu lực','Khách chưa thể phê duyệt phiên bản cũ. Kiểm tra lại phạm vi và giá rồi lập bản mới.',callout('Phiên bản cũ được giữ trong lịch sử','Thiết kế mục tiêu: bản mới sẽ có hạn và nội dung được kiểm tra lại.','amber'),button('Lập báo giá mới','revise-quote')+menu(),'warning');
    case 'dispatch':
    case 'created':
      return task(state.stage==='created'?'Phân công lệnh đã tạo':state.inspection?'Xếp lịch khảo sát tại máy':'Xếp lịch & phân công kỹ thuật viên',state.stage==='created'?`${state.orderNo} đang chờ người thực hiện. Tiếp tục phân công trên lệnh này.`:state.inspection?'Khảo sát giúp bổ sung nguyên nhân và phương án. Kết thúc khảo sát sẽ quay lại yêu cầu này.':'Phương án đã được chấp thuận. Chọn kỹ thuật viên và khoảng thời gian dự kiến.',`${state.technicianRejected?callout('Kỹ thuật viên đã từ chối','Phạm Văn Hùng: Không thể thực hiện tại thời điểm đã giao. Chọn người khác hoặc thống nhất lại lịch.','amber'):''}${state.quoteApproved?callout('Khách đã chấp thuận chi phí',`${state.quoteTotal} ₫ · Báo giá phiên bản ${state.revision}`):''}${dispatchForm()}`);
    case 'assigned':
      return task(state.inspection?'Khảo sát đang chờ kỹ thuật viên nhận':'Đang chờ kỹ thuật viên nhận việc','Lệnh và phân công đã được ghi nhận. Khi người được giao tiếp nhận, tiến trình sẽ cập nhật tại đây.',jobFacts()+'<span class="wait-indicator">Bên cần hành động: '+escapeHtml(state.technician)+'</span>',menu([['Thay đổi người thực hiện','reassign'],['Điều chỉnh lịch','reschedule'],['Hủy lệnh công việc','cancel-order',true]]),'wait');
    case 'accepted-job':
    case 'travelling':
    case 'executing':
    case 'hold': {
      const held = state.stage === 'hold';
      const title = held?'Công việc đang tạm dừng':state.stage==='travelling'?'Kỹ thuật viên đang di chuyển':state.inspection?'Đội kỹ thuật đang khảo sát':'Đội kỹ thuật đang thực hiện';
      const warning = held?callout('Trở ngại cần phối hợp',escapeHtml(state.holdReason),'amber'):state.inventoryHold?callout('Cấp phụ tùng đang chờ đối soát','Kho cần xác định kết quả giao dịch. Hoàn tất lệnh chỉ thực hiện sau khi giải quyết giữ giao dịch.','amber'):'';
      return task(title,held?'Theo dõi lý do và phối hợp với bên liên quan để tiếp tục.':'Quản lý theo dõi công việc tại đây. Kỹ thuật viên cập nhật tiến độ, checklist và kết quả.',jobFacts()+warning+(held?'<p class="summary-line">Bên cần phối hợp: Kho phụ tùng Đà Nẵng</p>':''),menu([['Xem công việc liên quan','job-info'],['Điều chỉnh lịch','reschedule'],['Hủy lệnh công việc','cancel-order',true]]),held?'warning':'wait');
    }
    case 'result':
      return task(state.outcome==='PARTIALLY_RESOLVED'?'Khách cần phản hồi phần việc đã xử lý':'Chờ khách xác nhận kết quả','Kỹ thuật viên đã nộp báo cáo. Yêu cầu còn mở cho tới khi khách xác nhận hoặc đề nghị xử lý tiếp.',resultContent()+'<span class="wait-indicator">Bên cần hành động: Đại diện khách hàng</span>',menu([['Ghi nhận xác nhận thay khách','confirm-on-behalf']]),state.outcome==='PARTIALLY_RESOLVED'?'warning':'wait');
    case 'followup':
      return task('Xem xét phương án xử lý tiếp','Lệnh đã kết thúc nhưng sự cố chưa được giải quyết. Xem nguyên nhân trước khi điều phối lần tiếp theo.',callout('Kết quả: chưa xử lý được',escapeHtml(state.unresolvedReason || 'Lỗi còn xuất hiện khi chạy đủ tải. Cần kiểm tra chuyên sâu phần điều khiển. Chưa xác nhận thiết bị vận hành ổn định.'),'amber'),button('Xem xét xử lý tiếp','followup-review')+menu(),'warning');
    case 'closed':
      return task('Yêu cầu đã được xác nhận hoàn tất','Hồ sơ kết thúc sau xác nhận kết quả thực tế. Bạn có thể tra cứu lại nội dung và lịch sử.',`<div class="success-symbol" aria-hidden="true">✓</div>${resultContent()}${callout('Đã ghi nhận xác nhận','Người xác nhận: '+escapeHtml(state.closedBy || 'Lê Thị Lan · Đại diện khách hàng')+' · Thời điểm: 12/12/2026, 14:30')}`,'','neutral');
    case 'cancelled':
    case 'rejected':
      return task(state.stage==='cancelled'?'Yêu cầu đã hủy':'Yêu cầu đã từ chối','Hồ sơ và lịch sử được giữ để đối chiếu.',callout('Lý do kết thúc',escapeHtml(state.endReason || 'Theo đề nghị và thông tin đã xác nhận.'),'neutral'),'','neutral');
    default: return task('Đang cập nhật hồ sơ','Tiếp tục theo trạng thái được xác nhận.');
  }
}

function customerTask() {
  if (state.stage==='quote-wait') return task('Xem và phản hồi báo giá','Kiểm tra các hạng mục, tổng chi phí và phạm vi công việc trước khi chấp thuận.',`<p class="stage-subheading">Phiên bản ${state.revision} · Hiệu lực đến ${previewDate(state.quoteValidUntil)}</p><p>Kiểm tra lỗi E04, thay cảm biến nhiệt CT-04 và chạy thử thiết bị.</p>${quoteTable()}<p class="hint">Bộ phận dịch vụ sẽ xếp lịch sau khi bạn đồng ý.</p>`,button('Chấp thuận báo giá','approve-quote')+button('Từ chối báo giá','reject-quote','text-button'));
  if (state.stage==='info') return task('Bộ phận dịch vụ cần bạn bổ sung','Cung cấp thông tin để bộ phận dịch vụ xác định phương án xử lý.',callout('Nội dung cần bổ sung',escapeHtml(state.infoQuestion),'neutral')+`<form class="form-stack" id="info-form"><label for="reply">Thông tin trả lời<textarea id="reply" name="reply" required placeholder="Mô tả thêm diễn biến và thông tin bạn biết…"></textarea></label><div class="action-row"><button type="submit" class="primary">Gửi thông tin bổ sung <span class="arrow" aria-hidden="true">→</span></button></div></form>`);
  if (state.stage==='result') {
    const partial=state.outcome==='PARTIALLY_RESOLVED';
    return task(partial?'Kiểm tra phần việc đã được xử lý':'Sự cố đã được xử lý theo báo cáo','Đọc kết quả thực hiện và đối chiếu với thiết bị thực tế trước khi xác nhận.',resultContent(),button(partial?'Xem và phản hồi kết quả':'Xác nhận đã xử lý xong','confirm-result')+button('Yêu cầu xử lý tiếp','reopen','text-button'),partial?'warning':'');
  }
  if (['closed','cancelled','rejected'].includes(state.stage)) return managerTask();
  if (state.stage==='quote-expired') return task('Báo giá đã hết hiệu lực','Bộ phận dịch vụ cần gửi báo giá mới để bạn xem xét. Bạn không cần chấp thuận phiên bản đã hết hạn.',`<p class="summary-line">Báo giá phiên bản ${state.revision} · ${escapeHtml(state.quoteTotal)} ₫</p>`,'','warning');
  const working=['assigned','accepted-job','executing','travelling','hold','created','dispatch'].includes(state.stage);
  return task(working?(state.inspection?'Yêu cầu đang được khảo sát':'Yêu cầu đang được bộ phận dịch vụ xử lý'):'Bộ phận dịch vụ đang xem xét yêu cầu',working?'Bạn có thể theo dõi tiến độ. Khi cần thông tin hoặc quyết định của bạn, nội dung sẽ xuất hiện tại đây.':'Chúng tôi sẽ phản hồi khi có phương án hoặc cần thêm thông tin.',working&&!['dispatch','created'].includes(state.stage)?jobFacts():callout(state.quoteApproved?'Chi phí đã được bạn chấp thuận':'Đã ghi nhận yêu cầu',state.quoteApproved?'Đang chờ bộ phận dịch vụ xếp lịch.':'Mã theo dõi: SR-261211-024. Không cần gửi lại yêu cầu.','neutral'),button('Trao đổi với bộ phận dịch vụ','write-comment','text-button'),'wait');
}

function technicianTask() {
  if (state.stage==='assigned') return task(state.inspection?'Bạn được giao khảo sát sự cố':'Bạn được giao xử lý sự cố','Xem địa điểm, nội dung và thời gian dự kiến. Tiếp nhận nếu có thể thực hiện công việc.',jobFacts(),button('Nhận việc','tech-accept')+button('Từ chối phân công','tech-reject','text-button'));
  if (state.stage==='accepted-job') return task('Chuẩn bị thực hiện công việc','Bạn đã nhận phân công. Khi đến nơi và bắt đầu thao tác, cập nhật công việc tại đây.',jobFacts(),button('Bắt đầu công việc','start-work')+menu([['Bắt đầu di chuyển','travel']]));
  if (state.stage==='travelling') return task('Di chuyển đến địa điểm phục vụ','Khi đã tới nơi, bắt đầu công việc để ghi nhận thời điểm thực hiện.',jobFacts(),button('Bắt đầu công việc','start-work'));
  if (state.stage==='executing') {
    return task(state.inspection?'Ghi nhận kết quả khảo sát':'Thực hiện và ghi nhận công việc','Chỉ xác nhận những nội dung bạn đã thực hiện. Hoàn tất sẽ mở phần báo cáo kết quả.',`<div class="stage-subheading">${state.orderNo} · Phạm Văn Hùng</div><div class="checklist"><label><input id="checklist" type="checkbox" ${state.checklist?'checked':''}>${state.inspection?'Đã kiểm tra mã lỗi và ghi nhận điều kiện phát sinh':'Đã thực hiện checklist bắt buộc và kiểm tra sau xử lý'}</label></div>${state.inventoryHold?callout('Chưa thể hoàn tất lệnh','Giao dịch cấp phụ tùng cần kho đối soát trước. Nội dung đã nhập có thể giữ lại để tiếp tục.','amber'):''}<details class="terms"><summary>Phụ tùng liên quan · chỉ mở khi có nhu cầu</summary><p>Xin cấp, xác nhận đã dùng và đề nghị trả thực hiện theo đúng lệnh. Không suy số đã dùng từ số đã xuất.</p></details>`,state.inventoryHold?button('Xem giao dịch cần đối soát','inventory-info','secondary'):button(state.inspection?'Hoàn tất khảo sát':'Hoàn tất công việc','complete')+menu([['Tạm dừng công việc','hold-work']]));
  }
  if (state.stage==='hold') return task('Công việc đang tạm dừng','Tiếp tục khi trở ngại đã được giải quyết.',callout('Lý do tạm dừng',escapeHtml(state.holdReason),'amber')+jobFacts(),button('Tiếp tục công việc','resume-work'),'warning');
  if (['result','followup','inspection-result','closed'].includes(state.stage)) return task('Báo cáo đã được ghi nhận','Kết quả kỹ thuật đã gửi cho bộ phận dịch vụ. Xác nhận đóng yêu cầu là bước riêng.',`<p class="stage-subheading">${state.orderNo} · Đã hoàn tất</p>${state.stage==='inspection-result'?callout('Đã hoàn tất khảo sát','Bộ phận dịch vụ đang dùng kết quả để chốt phương án.'):resultContent()}<p class="hint">Nếu có phụ tùng đã sử dụng, hoàn thành xác nhận sử dụng theo Service Report sau khi báo cáo được ghi nhận.</p>`,'','neutral');
  return task('Chưa có công việc được giao cho bạn','Tiếp nhận, thẩm định và thống nhất chi phí do bộ phận dịch vụ phụ trách. Công việc sẽ xuất hiện khi bạn được phân công.', '<div class="empty-role">Góc nhìn kỹ thuật viên chỉ hiển thị thao tác trên công việc được giao.</div>','','neutral');
}

function renderList() {
  main.innerHTML = `<div class="page-heading"><div><div class="eyebrow">Dịch vụ kỹ thuật · Đà Nẵng</div><h1>Yêu cầu dịch vụ</h1><p class="queue-intro">Mở hồ sơ để tiếp tục đúng việc cần làm. Thông tin thiết bị và bảo hành được tra cứu ngay khi mở.</p></div></div><div class="queue-tabs"><span class="active">Cần tôi xử lý</span><span>Chờ khách hàng</span><span>Đội đang thực hiện</span><span>Đã kết thúc</span></div><div class="card wide-table"><table class="queue-table"><thead><tr><th>Yêu cầu / Sự cố</th><th>Thiết bị / Khách hàng</th><th>Việc tiếp theo</th><th></th></tr></thead><tbody><tr><td><small>SR-261211-024</small><strong>Máy báo lỗi E04, làm lạnh không ổn định</strong><small>Vừa gửi · Ưu tiên cao</small></td><td><strong>TB-DN-024 · Sakura CW-5000</strong><small>Công ty An Phú · Xưởng Hòa Khánh</small></td><td>${badge('Cần xem xét')}<small>Quản lý dịch vụ</small></td><td>${button('Xử lý yêu cầu','open-record','secondary')}</td></tr></tbody></table></div><p class="hint" style="margin-top:15px">Danh sách minh họa một hồ sơ. Bộ chọn phía trên mở trực tiếp từng trường hợp để review.</p>`;
}
function render() {
  $('#scenario-note').innerHTML = `<strong>${escapeHtml(scenarios[currentScenario].label.split(' · ')[1])}</strong> · ${escapeHtml(scenarios[currentScenario].note)}`;
  $('#account-name').textContent = role === 'manager' ? 'Nguyễn Minh Anh' : role === 'customer' ? 'Lê Thị Lan' : 'Phạm Văn Hùng';
  $('#account-role').textContent = role === 'manager' ? 'Quản lý dịch vụ · Chi nhánh Đà Nẵng' : role === 'customer' ? 'Đại diện khách hàng · Công ty An Phú' : 'Kỹ thuật viên · Chi nhánh Đà Nẵng';
  $('#avatar').textContent = role === 'manager' ? 'MA' : role === 'customer' ? 'LL' : 'VH';
  if (location.hash === '#list') { renderList(); return; }
  const stage = stageNumber(), w = warrantyInfo();
  const tone=['quote-expired','quote-rejected','hold','followup','need-basis'].includes(state.stage)||state.outcome==='PARTIALLY_RESOLVED'?'amber':['cancelled','rejected'].includes(state.stage)?'red':'';
  main.innerHTML = `<div class="breadcrumbs"><a href="#list">Yêu cầu dịch vụ</a><span aria-hidden="true">/</span><span>SR-261211-024</span></div><div class="page-heading"><div><div class="eyebrow">${role==='manager'?'Xử lý yêu cầu':role==='customer'?'Theo dõi yêu cầu':'Thực hiện công việc'} · SR-261211-024</div><h1>Máy báo lỗi E04, làm lạnh không ổn định</h1><div class="heading-meta">${badge(statusText(),tone)}<span class="priority">Ưu tiên cao</span><span>Công ty An Phú</span></div></div>${button('↻ Cập nhật','refresh','plain-button')}</div><ol class="progress" aria-label="Tiến trình xử lý">${['Tiếp nhận','Phương án','Điều phối','Thực hiện','Xác nhận'].map((name,i)=>`<li class="${i<stage?'done':i===stage?'current':''}" ${i===stage?'aria-current="step"':''}><span class="step-number">${i<stage?'✓':i+1}</span><span>${name}</span></li>`).join('')}</ol><div class="mobile-equipment"><strong>TB-DN-024 · Sakura CW-5000</strong>${badge(w.label,w.tone)}</div><div class="workspace"><div class="main-column">${issueCard()}${role==='manager'?managerTask():role==='customer'?customerTask():technicianTask()}<div id="sub-choice"></div>${folds()}</div>${equipment()}</div>`;
}

function transition(stage, event, changes = {}) {
  if(['cancelled','rejected'].includes(stage)) changes.endedAtStage=stageNumber();
  state = {...state, ...changes, stage, history:[...state.history,event]};
  render();
  $('#task-title')?.focus({preventScroll:true});
}
function notify(message) {
  const toast = $('#toast'); toast.textContent = message; toast.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(()=>{toast.hidden=true;},4500);
}
function showDialog(title, description, fields, submitText, onSubmit, informational = false) {
  if (dialog.open) dialog.close();
  lastFocus = document.activeElement;
  $('#dialog-content').innerHTML = `<form id="dialog-form" class="dialog-form"><h2 id="dialog-title">${title}</h2><p>${description}</p>${fields}<div class="action-row">${informational?'':button('Quay lại','close-dialog','text-button')}<button type="submit" class="${informational?'secondary':'primary'}">${submitText}</button></div></form>`;
  dialogAction = onSubmit;
  dialog.showModal();
}
function closeDialog() { dialog.close(); if(lastFocus?.isConnected) lastFocus.focus(); }
function completeFlow(data) {
  const outcome=data.get('outcome');
  const report=String(data.get('report')).trim();
  if(state.inspection){transition('inspection-result','Kỹ thuật viên hoàn tất khảo sát',{inspection:false,completedSurvey:true,report});}
  else if(outcome==='UNRESOLVED') transition('followup','Kỹ thuật viên hoàn tất lệnh, sự cố chưa được giải quyết',{outcome,report,unresolvedReason:report});
  else transition('result','Kỹ thuật viên gửi báo cáo, yêu cầu chờ khách xác nhận',{outcome,report});
  notify('Bản mẫu: đã ghi nhận báo cáo minh họa.');
}
function saveQuoteDraft(data) {
  state.quoteQuantity=Number(data.get('quantity'))||1;
  state.quoteTotal=new Intl.NumberFormat('vi-VN').format(state.quoteQuantity*850000+300000);
  state.quoteScope=String(data.get('scope')).trim();
  state.quoteValidUntil=String(data.get('validUntil'));
}

document.addEventListener('click',(event)=>{
  const target=event.target.closest('[data-action]'); if(!target)return;
  const action=target.dataset.action;
  switch(action){
    case 'open-record': location.hash=`case=${currentScenario}`; render(); break;
    case 'close-dialog': closeDialog(); break;
    case 'refresh': notify('Bản mẫu đang hiển thị trạng thái minh họa hiện tại.'); break;
    case 'retry-warranty': state.warranty='in'; render(); notify('Bản mẫu: tra cứu đã có kết quả, thiết bị còn thời hạn.'); break;
    case 'begin': transition(state.warranty==='unknown'?'need-basis':state.assessment?'coverage':state.warranty==='in'?'covered':'notcovered','Quản lý bắt đầu xử lý và ghi nhận kiểm tra bảo hành'); break;
    case 'accept': transition('dispatch','Đã tiếp nhận yêu cầu theo bảo hành',{decision:'COVERED',inspection:false}); notify('Đã tiếp nhận minh họa. Tiếp tục chọn kỹ thuật viên; lệnh chưa được tạo.'); break;
    case 'quote-new': transition('quote-edit','Bắt đầu soạn báo giá'); break;
    case 'quote-edit': transition('quote-edit','Quay lại bản nháp báo giá'); break;
    case 'save-draft': { const form = $('#quote-form'); if(!form.reportValidity())break; const data = new FormData(form); saveQuoteDraft(data); notify('Bản mẫu: đã giữ bản nháp minh họa trong phiên này.'); break; }
    case 'send-quote': transition('quote-wait','Gửi báo giá cho đại diện khách hàng'); notify('Đổi góc nhìn Đại diện khách hàng để xem và phản hồi báo giá.'); break;
    case 'approve-quote': showDialog('Chấp thuận báo giá',`Bạn đồng ý phạm vi đã xem và tổng chi phí ${state.quoteTotal} ₫. Bộ phận dịch vụ sẽ tiếp tục điều phối.`, '<label><input type="checkbox" required name="agree">Tôi đã xem nội dung và đồng ý báo giá phiên bản '+state.revision+'.</label>','Xác nhận chấp thuận',()=>{transition('dispatch','Khách chấp thuận báo giá',{quoteApproved:true});notify('Đổi góc nhìn Quản lý dịch vụ để xếp lịch và phân công.');}); break;
    case 'reject-quote': showDialog('Từ chối báo giá','Nêu phần chưa đồng ý để bộ phận dịch vụ xem lại phương án.','<label>Lý do từ chối<textarea name="reason" required></textarea></label>','Gửi phản hồi',(data)=>transition('quote-rejected','Khách từ chối báo giá',{quoteRejectReason:String(data.get('reason')).trim()})); break;
    case 'revise-quote':
      if(state.stage==='quote-expired')showDialog('Lập báo giá mới sau hết hạn','Đây là UX mục tiêu. API hiện hành cần bổ sung đường xử lý báo giá hết hạn trước khi chức năng này hoạt động với dữ liệu thật.','<p>Bản cũ giữ nguyên. Bản mới cần kiểm tra lại giá và có thời hạn mới.</p>','Xem bản nháp minh họa',()=>transition('quote-edit','Bản mẫu mở báo giá mới sau hết hạn',{revision:state.revision+1}));
      else transition('quote-edit','Lập phiên bản báo giá mới',{revision:state.revision+1});
      break;
    case 'need-basis-options': {
      const slot=$('#sub-choice'); slot.innerHTML=`<section class="sub-choice"><h3>Cần thêm thông tin từ đâu?</h3><p class="hint">Chọn cách bổ sung căn cứ cho hồ sơ này.</p>${button('Khách cung cấp thêm thông tin','request-info','secondary')}${button('Kỹ thuật viên khảo sát tại máy','survey-plan','secondary')}</section>`; slot.scrollIntoView({block:'nearest',behavior:'smooth'}); slot.querySelector('button').focus({preventScroll:true}); break;
    }
    case 'request-info': showDialog('Yêu cầu khách bổ sung','Câu hỏi sẽ xuất hiện trong hồ sơ khách hàng. Yêu cầu tạm chuyển sang chờ thông tin.',`<label>Thông tin cần bổ sung<textarea name="question" required>${escapeHtml(state.infoQuestion)}</textarea></label>`,'Gửi yêu cầu bổ sung',(data)=>{transition('info','Gửi yêu cầu bổ sung cho khách',{infoQuestion:String(data.get('question')).trim()});notify('Đổi góc nhìn Đại diện khách hàng để gửi thông tin.');}); break;
    case 'survey-plan': transition('dispatch','Chuẩn bị khảo sát để bổ sung căn cứ',{inspection:true,existingOrder:false}); break;
    case 'review-survey': transition(state.assessment?'coverage':state.warranty==='in'?'covered':'notcovered','Quản lý xem kết quả khảo sát để chốt phương án',{inspection:false}); break;
    case 'create-unassigned': showDialog('Tạo lệnh trước, phân công sau','Tạo một lệnh chờ người thực hiện. Sau đó phân công trên chính lệnh này, không tạo thêm lệnh khác.','','Tạo lệnh chờ phân công',()=>transition('created','Đã tạo lệnh công việc, chờ phân công',{existingOrder:true})); break;
    case 'tech-accept': transition('accepted-job','Kỹ thuật viên tiếp nhận phân công'); break;
    case 'tech-reject': showDialog('Từ chối phân công','Quản lý sẽ thấy lý do và phân công người khác.','<label>Lý do<textarea name="reason" required></textarea></label>','Gửi lý do từ chối',()=>{transition('created','Kỹ thuật viên từ chối phân công',{technicianRejected:true,existingOrder:true});notify('Đổi góc nhìn Quản lý dịch vụ để phân công lại.');}); break;
    case 'travel': transition('travelling','Kỹ thuật viên bắt đầu di chuyển'); break;
    case 'start-work': transition('executing','Kỹ thuật viên bắt đầu thực hiện'); break;
    case 'reassign': transition('created','Mở biểu mẫu đổi người thực hiện',{existingOrder:true}); break;
    case 'reschedule': showDialog('Điều chỉnh lịch','Thay đổi khung giờ trên lệnh hiện tại. Không thay người thực hiện hoặc tạo lệnh mới.','<label>Bắt đầu<input type="datetime-local" name="start" value="2026-12-12T10:00" required></label><label>Kết thúc<input type="datetime-local" name="end" value="2026-12-12T11:30" required></label>','Lưu lịch',(data)=>{if(data.get('end')<=data.get('start')){notify('Giờ kết thúc phải sau giờ bắt đầu. Mở điều chỉnh lịch để nhập lại.');return;}state.scheduleStart=String(data.get('start'));state.scheduleEnd=String(data.get('end'));state.history.push('Quản lý điều chỉnh lịch lệnh công việc');render();notify('Bản mẫu: lịch điều chỉnh đã được ghi nhận minh họa.');}); break;
    case 'hold-work': showDialog('Tạm dừng công việc','Ghi rõ trở ngại để bộ phận dịch vụ và kho cùng phối hợp.','<label>Lý do tạm dừng<textarea name="reason" required></textarea></label>','Xác nhận tạm dừng',(data)=>transition('hold','Kỹ thuật viên tạm dừng công việc',{holdReason:String(data.get('reason')).trim()})); break;
    case 'resume-work': transition('executing','Kỹ thuật viên tiếp tục công việc'); break;
    case 'complete':
      if(!state.checklist){notify('Hoàn thành checklist bắt buộc trước khi gửi báo cáo.');$('#checklist')?.focus();break;}
      showDialog(state.inspection?'Báo cáo khảo sát':'Hoàn tất công việc',state.inspection?'Ghi nguyên nhân, bằng chứng và đề xuất xử lý. Kết quả sẽ quay lại bộ phận dịch vụ.':'Chọn đúng kết quả và ghi rõ công việc đã thực hiện, phần còn lại nếu có.',`${state.inspection?'':'<label>Kết quả<select name="outcome"><option value="RESOLVED">Đã xử lý xong</option><option value="PARTIALLY_RESOLVED">Chỉ xử lý được một phần</option><option value="UNRESOLVED">Chưa xử lý được</option></select></label>'}<label>${state.inspection?'Kết quả khảo sát':'Tóm tắt kết quả / phần còn lại / lý do chưa xử lý'}<textarea name="report" required>${state.inspection?'Cảm biến nhiệt hoạt động không ổn định. Đề nghị kiểm tra điều kiện bảo hành và thay cảm biến theo phương án được chấp thuận.':escapeHtml(state.report)}</textarea></label><details class="terms"><summary>Ghi nhận tại hiện trường nếu có</summary><p>Chữ ký, tài liệu và phụ tùng chỉ mở khi phát sinh. Xác nhận tại hiện trường chưa tự đóng yêu cầu của khách.</p></details>`,'Gửi báo cáo hoàn tất',completeFlow); break;
    case 'confirm-result': showDialog(state.outcome==='PARTIALLY_RESOLVED'?'Phản hồi kết quả xử lý một phần':'Xác nhận đã xử lý xong',state.outcome==='PARTIALLY_RESOLVED'?'Bạn đã đọc phần còn lại và muốn kết thúc yêu cầu với phạm vi đã thực hiện? Nếu còn cần xử lý, quay lại chọn Yêu cầu xử lý tiếp.':'Chỉ xác nhận khi bạn đã đối chiếu với thiết bị và đồng ý kết quả.',`<label><input type="checkbox" required>Tôi đã đọc kết quả ${state.outcome==='PARTIALLY_RESOLVED'?'một phần và đồng ý kết thúc với phạm vi này':'và xác nhận sự cố đã được xử lý'}.</label>`,'Xác nhận kết quả',()=>transition('closed','Khách xác nhận kết quả và đóng yêu cầu',{closedBy:'Lê Thị Lan · Đại diện khách hàng'})); break;
    case 'confirm-on-behalf': showDialog('Ghi nhận xác nhận thay khách','Chỉ sử dụng khi khách đã xác nhận thực tế qua kênh khác. Không đóng thay vì khách chưa phản hồi.','<label><input type="checkbox" required>Khách đã xác nhận và tôi được phép ghi nhận theo quyền hiện hành.</label>','Ghi nhận xác nhận',()=>transition('closed','Quản lý ghi nhận xác nhận thay khách',{closedBy:'Nguyễn Minh Anh · Ghi nhận thay khách'})); break;
    case 'reopen': showDialog('Yêu cầu tiếp tục xử lý','Mô tả vấn đề còn gặp để bộ phận dịch vụ đánh giá và xử lý tiếp.','<label>Nội dung cần xử lý tiếp<textarea name="reason" required></textarea></label>','Gửi yêu cầu xử lý tiếp',(data)=>{transition('followup','Khách đề nghị tiếp tục xử lý',{unresolvedReason:String(data.get('reason')).trim(),reopened:true});notify('Đổi góc nhìn Quản lý dịch vụ để xem phương án tiếp theo.');}); break;
    case 'followup-review': transition(state.reopened&&state.assessment?'coverage':'dispatch','Quản lý xem xét phương án lần tiếp theo',{inspection:false,existingOrder:false,decision:state.reopened?'':state.decision}); break;
    case 'cancel-request':
    case 'reject-request': showDialog(action==='cancel-request'?'Hủy yêu cầu':'Từ chối tiếp nhận','Hồ sơ kết thúc và giữ lịch sử, lý do sẽ hiển thị theo phạm vi khách được xem.','<label>Lý do<textarea name="reason" required></textarea></label>',action==='cancel-request'?'Xác nhận hủy':'Xác nhận từ chối',(data)=>transition(action==='cancel-request'?'cancelled':'rejected','Quản lý kết thúc yêu cầu',{endReason:String(data.get('reason')).trim()})); break;
    case 'cancel-order': showDialog('Hủy lệnh công việc','Mặc định giữ yêu cầu để tiếp tục xử lý hoặc phân công lệnh khác.','<label>Lý do hủy lệnh<textarea name="reason" required></textarea></label><label><input type="checkbox" name="cancelRequest">Hủy luôn yêu cầu dịch vụ. Khách sẽ không còn chờ xử lý.</label>','Xác nhận hủy lệnh',(data)=>transition(data.get('cancelRequest')?'cancelled':state.inspection?'coverage':'dispatch','Quản lý hủy lệnh công việc',{endReason:String(data.get('reason')).trim(),inspection:false,existingOrder:false})); break;
    case 'equipment-info':
    case 'warranty-info': showDialog('Hồ sơ của thiết bị TB-DN-024','Thông tin tra cứu gắn đúng máy và cam kết đã áp dụng. Chỉ đọc dữ liệu không tự đổi quyết định tiếp nhận.',`<p><strong>SKR-5000-02416</strong> · Sakura CW-5000</p><p>Công ty An Phú · Xưởng Hòa Khánh</p><p>${escapeHtml(warrantyInfo().label)} · ${escapeHtml(warrantyInfo().date)}</p>${terms()}`,'Đóng',()=>{},true); break;
    case 'job-info': showDialog('Lệnh công việc liên quan','Trang yêu cầu giữ tóm tắt; trang lệnh chuyên sâu chứa checklist, nhật ký và vật tư theo đúng quyền.',jobFacts(),'Quay lại yêu cầu',()=>{},true); break;
    case 'inventory-info': showDialog('Cần kho đối soát giao dịch','Lệnh chưa thể hoàn tất khi còn giữ giao dịch cấp phụ tùng.','<p>Kho Đà Nẵng cần kiểm tra giao dịch đã ghi nhận hay chưa bằng đúng mã giao dịch cũ. Không tạo giao dịch cấp mới để thử lại.</p>','Đóng',()=>{},true); break;
    case 'write-comment': showDialog('Trao đổi về yêu cầu','Nội dung trong bản mẫu sẽ hiển thị ở mục Trao đổi.','<label>Nội dung<textarea name="content" required></textarea></label>','Gửi trao đổi',(data)=>{state.response=String(data.get('content')).trim();render();notify('Bản mẫu: đã ghi nhận nội dung trao đổi.');}); break;
  }
});

document.addEventListener('submit',(event)=>{
  const form=event.target;
  if(!['assessment-form','quote-form','dispatch-form','info-form','dialog-form'].includes(form.id))return;
  event.preventDefault();
  if(!form.reportValidity())return;
  const data=new FormData(form);
  if(form.id==='dialog-form'){const callback=dialogAction;closeDialog();if(callback)callback(data);return;}
  if(form.id==='assessment-form'){
    const cause=data.get('cause'),decision=data.get('decision');
    if(state.warranty==='in'&&((cause==='factory'&&decision==='NOT_COVERED')||(cause!=='factory'&&decision==='COVERED'))){$('#assessment-error').textContent='Kết luận cần phù hợp nguyên nhân và điều khoản của máy. Nếu chưa rõ, bổ sung căn cứ trước.';return;}
    transition(decision==='COVERED'?'covered':'notcovered','Quản lý lưu kết luận phạm vi bảo hành',{decision,reason:String(data.get('reason')).trim()});
  }
  if(form.id==='quote-form'){
    saveQuoteDraft(data);
    transition('quote-review','Lưu và xem trước báo giá');
  }
  if(form.id==='dispatch-form'){
    if(data.get('end')<=data.get('start')){notify('Giờ kết thúc phải sau giờ bắt đầu.');$('#end').focus();return;}
    transition('assigned','Đã tạo lệnh và giao kỹ thuật viên',{technician:String(data.get('technician')),existingOrder:true,scheduleStart:String(data.get('start')),scheduleEnd:String(data.get('end'))});
    notify('Đổi góc nhìn Kỹ thuật viên để tiếp nhận công việc.');
  }
  if(form.id==='info-form'){
    transition(state.warranty==='unknown'?'need-basis':state.assessment?'coverage':state.warranty==='in'?'covered':'notcovered','Khách bổ sung thông tin, hồ sơ trở lại xem xét',{response:String(data.get('reply')).trim()});
    notify('Đổi góc nhìn Quản lý dịch vụ để tiếp tục xem xét.');
  }
});
document.addEventListener('change',(event)=>{
  if(event.target.id==='checklist')state.checklist=event.target.checked;
  if(event.target.id==='technician'){
    const note=$('#schedule-note');note.hidden=!event.target.value;note.textContent=event.target.value==='Nguyễn Thị Mai'?'Có công việc được giao trong ngày. Cần kiểm tra lịch trước khi xác nhận.':'Lịch minh họa: chưa có công việc trong khoảng 09:00–10:30; cần kiểm tra lại trước khi giao việc thật.';
  }
});
document.addEventListener('input',(event)=>{
  if(event.target.name!=='quantity'||!event.target.closest('#quote-form'))return;
  const quantity=Number(event.target.value);
  if(!Number.isInteger(quantity)||quantity<1||quantity>50)return;
  $('#part-total').textContent=new Intl.NumberFormat('vi-VN').format(quantity*850000)+' ₫';
  $('#quote-total').textContent=new Intl.NumberFormat('vi-VN').format(quantity*850000+300000)+' ₫';
});
scenarioSelect.innerHTML=Object.entries(scenarios).map(([key,s])=>`<option value="${key}">${s.label}</option>`).join('');
scenarioSelect.addEventListener('change',()=>resetScenario(scenarioSelect.value));
roleSelect.addEventListener('change',()=>{role=roleSelect.value;render();});
$('#reset').addEventListener('click',()=>resetScenario(currentScenario,true));
window.addEventListener('hashchange',()=>{
  const match=location.hash.match(/^#case=([A-Za-z]+)$/);
  if(match&&Object.hasOwn(scenarios,match[1])){
    if(match[1]!==currentScenario)resetScenario(match[1],true);
    else if(!document.querySelector('.workspace'))render();
  }else render();
});
const initial=location.hash.match(/^#case=([A-Za-z]+)$/)?.[1];
resetScenario(initial&&Object.hasOwn(scenarios,initial)?initial:'policy');

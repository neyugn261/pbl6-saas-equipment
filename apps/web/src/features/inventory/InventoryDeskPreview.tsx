import { useState } from "react";
import { WarehouseTabs } from "./WarehouseOperations";
import { downloadBlob, makeXlsxWorkbook } from "../equipment/spreadsheet";
import { receiptColumns } from "./warehouse-receipt-data";
const samples = [
  {
    sku: "PT-000123",
    name: "Bộ nguồn 24V–5A",
    group: "Bộ nguồn",
    model: "Máy in Zebra ZT411",
    location: "A03 / Tầng 02",
    available: 8,
    held: 2,
    quarantine: 1,
    date: "28/11/2026",
  },
  {
    sku: "PT-000124",
    name: "Cảm biến nhiệt NTC 10K",
    group: "Cảm biến",
    model: "Điều hòa Daikin FTXM",
    location: "B01 / Tầng 03",
    available: 0,
    held: 0,
    quarantine: 2,
    date: "27/11/2026",
  },
  {
    sku: "PT-000125",
    name: "Vòng bi 6204-2RS",
    group: "Cơ khí",
    model: "Bơm Grundfos CM5",
    location: "C02 / Tầng 01",
    available: 24,
    held: 0,
    quarantine: 0,
    date: "25/11/2026",
  },
];
/** Design Studio only. Authenticated pages use WarehouseSupport/InventoryPages and real APIs. */
export function InventoryDeskPreview() {
  const [tab, setTab] = useState("stock"),
    [search, setSearch] = useState(""),
    [group, setGroup] = useState(""),
    [importing, setImporting] = useState(false),
    [step, setStep] = useState(1),
    [notice, setNotice] = useState("");
  const [warehouse, setWarehouse] = useState("Kho Hải Châu"),
    [date, setDate] = useState("2026-11-28");
  const [stage, setStage] = useState(0),
    [who, setWho] = useState("request"),
    [received, setReceived] = useState("2");
  const [sourceConfirm, setSourceConfirm] = useState(false),
    [destConfirm, setDestConfirm] = useState(false);
  const rows = samples.filter(
    (r) =>
      `${r.sku} ${r.name} ${r.model}`
        .toLocaleLowerCase("vi")
        .includes(search.toLocaleLowerCase("vi")) &&
      (!group || r.group === group),
  );
  return (
    <div className="inventory-page">
      <header className="inventory-ops-heading">
        <div>
          <h2>Kho phụ tùng</h2>
          <p>
            Nhận hàng, tìm đúng phụ tùng và xử lý phiếu tại kho được phân công.
          </p>
        </div>
        <label>
          Kho minh họa
          <select
            value={warehouse}
            onChange={(e) => setWarehouse(e.target.value)}
          >
            <option>Kho Hải Châu</option>
            <option>Kho Sơn Trà</option>
            <option>Kho Sài Gòn</option>
          </select>
        </label>
        <button
          className="ws-button"
          type="button"
          onClick={() => {
            setImporting(true);
            setStep(1);
          }}
        >
          Nhập từ file
        </button>
      </header>
      <div className="inventory-preview-stats">
        {[
          ["requests", "Chờ cấp", "4"],
          ["support", "Hỗ trợ liên kho", "2"],
          ["requests", "Chờ nhận trả", "1"],
          ["stock", "Cần kiểm tra", "3"],
        ].map(([t, l, n]) => (
          <button key={l} type="button" onClick={() => setTab(t)}>
            <span>{l}</span>
            <strong>{n}</strong>
            <small>Mở việc cần xử lý →</small>
          </button>
        ))}
      </div>
      <WarehouseTabs active={tab} onSelect={setTab} />
      {notice && (
        <p className="inventory-warning" role="status">
          {notice}
        </p>
      )}
      {importing && (
        <section className="m1-card inventory-ops-card">
          <div className="inventory-ops-heading">
            <h2>Nhập hàng từ XLSX / CSV</h2>
            <button
              className="ws-button ws-button--secondary"
              onClick={() => setImporting(false)}
            >
              Đóng
            </button>
          </div>
          <ol className="inventory-steps">
            {["Thông tin phiếu", "Đối chiếu file", "Xác nhận ghi tồn"].map(
              (l, i) => (
                <li key={l} aria-current={step === i + 1 ? "step" : undefined}>
                  {i + 1}. {l}
                </li>
              ),
            )}
          </ol>
          {step === 1 ? (
            <div className="inventory-ops-form">
              <label>
                Kho nhận
                <input readOnly value={warehouse} />
              </label>
              <label>
                Chứng từ
                <input defaultValue="NK-2026-001" />
              </label>
              <label>
                Ngày thực nhập
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label>
                Nguồn hàng
                <input defaultValue="Nhà cung cấp Minh Phát" />
              </label>
              <button
                className="ws-button"
                disabled={!date}
                onClick={() => setStep(2)}
              >
                Tiếp tục đối chiếu
              </button>
            </div>
          ) : (
            <>
              <p>
                {warehouse} · Ngày thực nhập {date} · 2 dòng minh họa hợp lệ
              </p>
              <div className="ws-table-wrap">
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>Mã phụ tùng</th>
                      <th>Tên</th>
                      <th>Thực nhận</th>
                      <th>Kệ / tầng</th>
                      <th>Kiểm tra</th>
                    </tr>
                  </thead>
                  <tbody>
                    {samples.slice(0, 2).map((r) => (
                      <tr key={r.sku}>
                        <td>{r.sku}</td>
                        <td>{r.name}</td>
                        <td>10 cái</td>
                        <td>{r.location}</td>
                        <td>Đã có trong danh mục</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                Ngày thực nhập dùng chung cho toàn phiếu. Thời điểm hệ thống ghi
                sẽ được lưu riêng khi xác nhận.
              </p>
              <div className="ws-actions">
                <button
                  className="ws-button ws-button--secondary"
                  onClick={() => setStep(Math.max(1, step - 1))}
                >
                  Quay lại
                </button>
                {step === 2 ? (
                  <button className="ws-button" onClick={() => setStep(3)}>
                    Xem phiếu trước khi nhập
                  </button>
                ) : (
                  <button
                    className="ws-button"
                    onClick={() => {
                      setNotice(
                        "Đã xác nhận trong bản thiết kế minh họa. Chưa ghi tồn kho thật.",
                      );
                      setImporting(false);
                    }}
                  >
                    Xác nhận phiếu minh họa
                  </button>
                )}
              </div>
            </>
          )}
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={() =>
              downloadBlob(
                new Blob(
                  [
                    makeXlsxWorkbook([
                      {
                        name: "Thông tin phiếu",
                        headers: ["field", "value"],
                        rows: [
                          { field: "receivedOn", value: date },
                          { field: "documentReference", value: "NK-2026-001" },
                          { field: "note", value: "Nhập bổ sung" },
                        ],
                      },
                      {
                        name: "Phụ tùng",
                        headers: receiptColumns,
                        rows: [
                          {
                            sku: "PT-000123",
                            quantity: "10",
                            shelf: "A03",
                            level: "02",
                            unit: "cái",
                            name: "Bộ nguồn 24V–5A",
                          },
                        ],
                      },
                    ]),
                  ],
                  {
                    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                  },
                ),
                "mau-nhap-kho.xlsx",
              )
            }
          >
            Tải mẫu XLSX có ngày thực nhập
          </button>
        </section>
      )}
      {tab === "stock" && (
        <section className="m1-card inventory-ops-card">
          <div className="inventory-ops-form">
            <label>
              Tìm phụ tùng
              <input
                placeholder="Mã, tên, mã hãng hoặc model thiết bị…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <label>
              Nhóm phụ tùng
              <select value={group} onChange={(e) => setGroup(e.target.value)}>
                <option value="">Tất cả nhóm</option>
                {samples.map((r) => (
                  <option key={r.group}>{r.group}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Phụ tùng</th>
                  <th>Dùng cho thiết bị</th>
                  <th>Có thể cấp</th>
                  <th>Đang giữ</th>
                  <th>Chờ kiểm tra</th>
                  <th>Kệ / tầng</th>
                  <th>Nhập gần nhất</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.sku}>
                    <td>
                      <strong>{r.name}</strong>
                      <br />
                      <small>{r.sku}</small>
                    </td>
                    <td>{r.model}</td>
                    <td>
                      <strong>{r.available}</strong> cái
                    </td>
                    <td>{r.held}</td>
                    <td>{r.quarantine}</td>
                    <td>{r.location}</td>
                    <td>{r.date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && <p>Không có phụ tùng phù hợp. Thử bỏ bớt bộ lọc.</p>}
        </section>
      )}
      {tab === "requests" && (
        <section className="m1-card inventory-ops-card">
          <h2>Phiếu cần cấp</h2>
          <article className="inventory-transfer">
            <header>
              <strong>PR-2026-0042 · WO-2045</strong>
              <span className="inventory-urgent">Cần gấp</span>
            </header>
            <p>KTV Nguyễn An cần 2 cảm biến nhiệt NTC 10K.</p>
            <p>Kho Hải Châu: 0 cái có thể cấp. Kho Sơn Trà: 6 cái.</p>
            <button
              className="ws-button"
              onClick={() => {
                setTab("support");
                setStage(0);
              }}
            >
              Xin kho khác hỗ trợ
            </button>
          </article>
          <h3>Chờ nhận trả</h3>
          <p>PRT-2026-0018 · KTV Lê Bình đề nghị trả 1 bộ nguồn chưa dùng.</p>
          <button
            className="ws-button ws-button--secondary"
            onClick={() =>
              setNotice(
                "Khi nhận trả: kiểm tra số thực nhận, tình trạng và vị trí. Hàng hỏng đưa chờ kiểm tra, không cộng vào lượng có thể cấp.",
              )
            }
          >
            Xem quy tắc nhận trả
          </button>
        </section>
      )}
      {tab === "support" && (
        <section className="m1-card inventory-ops-card">
          <h2>Hỗ trợ liên kho · giao trực tiếp KTV</h2>
          <p>Kho Hải Châu xin kho Sơn Trà cấp 2 cảm biến cho WO-2045.</p>
          <label>
            Thao tác với tư cách
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="request">Thủ kho Hải Châu · kho yêu cầu</option>
              <option value="source">Thủ kho Sơn Trà · kho nguồn</option>
              <option value="tech">Kỹ thuật viên Nguyễn An</option>
            </select>
          </label>
          <article className="inventory-transfer">
            <header>
              <strong>CK-2026-0012</strong>
              <span className="inventory-state">
                {
                  [
                    "Chờ kho nguồn phản hồi",
                    "Đã đồng ý · giữ 2 cái",
                    "Đã xuất · chờ KTV nhận",
                    "KTV đã nhận · chờ báo cáo",
                    "Chờ xác nhận hai thủ kho",
                    "Đã đối soát",
                  ][stage]
                }
              </span>
            </header>
            <p>
              Thủ kho Hải Châu đã xác nhận nhu cầu và đồng ý giao thẳng. Kho Hải
              Châu không tăng tồn.
            </p>
            <ol>
              <li>Kho yêu cầu xác nhận: đã có</li>
              <li>
                Kho nguồn xác nhận xuất: {stage >= 2 ? "đã có" : "chưa có"}
              </li>
              <li>
                KTV báo cáo thực nhận:{" "}
                {stage >= 3 ? `${received} cái` : "chưa có"}
              </li>
              <li>
                Báo cáo đã dùng / còn lại:{" "}
                {stage >= 4 ? "đã dùng 2, còn 0" : "chưa có"}
              </li>
              <li>
                Đối soát: kho nguồn {sourceConfirm ? "đã xác nhận" : "đang chờ"}
                , kho yêu cầu {destConfirm ? "đã xác nhận" : "đang chờ"}
              </li>
            </ol>
            {who === "source" && stage === 0 && (
              <button className="ws-button" onClick={() => setStage(1)}>
                Đồng ý hỗ trợ & giữ 2 cái
              </button>
            )}
            {who === "source" && stage === 1 && (
              <button className="ws-button" onClick={() => setStage(2)}>
                Xác nhận xuất cho KTV
              </button>
            )}
            {who === "tech" && stage === 2 && (
              <div className="inventory-ops-form">
                <label>
                  Số thực nhận
                  <input
                    value={received}
                    onChange={(e) => setReceived(e.target.value)}
                    type="number"
                    min="0"
                    max="2"
                  />
                </label>
                <button
                  className="ws-button"
                  disabled={received !== "2"}
                  onClick={() => setStage(3)}
                >
                  Xác nhận đã nhận đủ
                </button>
                {received !== "2" && (
                  <p>
                    Nhận khác số đã xuất: cần hai thủ kho đối soát phần chênh
                    lệch.
                  </p>
                )}
              </div>
            )}
            {who === "tech" && stage === 3 && (
              <button className="ws-button" onClick={() => setStage(4)}>
                Báo cáo đã dùng 2 · còn 0
              </button>
            )}
            {who === "source" && stage === 4 && !sourceConfirm && (
              <button
                className="ws-button"
                onClick={() => {
                  setSourceConfirm(true);
                  if (destConfirm) setStage(5);
                }}
              >
                Kho nguồn xác nhận đối soát
              </button>
            )}
            {who === "request" && stage === 4 && !destConfirm && (
              <button
                className="ws-button"
                onClick={() => {
                  setDestConfirm(true);
                  if (sourceConfirm) setStage(5);
                }}
              >
                Kho yêu cầu xác nhận đối soát
              </button>
            )}
            <button
              className="ws-button ws-button--secondary"
              onClick={() => {
                setStage(0);
                setSourceConfirm(false);
                setDestConfirm(false);
              }}
            >
              Đặt lại ví dụ
            </button>
          </article>
        </section>
      )}
      {tab === "assignment" && (
        <section className="m1-card inventory-ops-card">
          <h2>Tenant Admin · phân công thủ kho</h2>
          <p>
            Chọn nhân viên có vai trò thủ kho và kho thuộc đúng chi nhánh chính.
          </p>
          <div className="inventory-ops-form">
            <label>
              Chi nhánh
              <select>
                <option>Đà Nẵng · Hải Châu</option>
              </select>
            </label>
            <label>
              Kho
              <select>
                <option>Kho Hải Châu</option>
              </select>
            </label>
            <label>
              Nhân viên
              <select>
                <option>Trần Minh · thủ kho</option>
                <option>Phạm Bình · thủ kho</option>
              </select>
            </label>
            <label>
              Lý do
              <input placeholder="Phân công nhận việc" />
            </label>
            <button
              className="ws-button"
              onClick={() =>
                setNotice(
                  "Bản minh họa: lưu lịch sử người phân công, người được gán, kho trước/sau và lý do.",
                )
              }
            >
              Lưu phân công mẫu
            </button>
          </div>
          <details>
            <summary>Lịch sử phân công thủ kho</summary>
            <p>
              28/11/2026 · Tenant Admin phân công Trần Minh vào kho Hải Châu ·
              Nhận việc.
            </p>
          </details>
        </section>
      )}
    </div>
  );
}

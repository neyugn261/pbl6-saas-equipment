import scenario from "../../../../../scripts/demo/catalogue-walkthrough.json";
import seededModels from "../../../../../scripts/demo/appliance-catalogue.json";
import {
  serviceCatalogueWorkbook,
  serviceHandoverWorkbook,
} from "./handover-file";
import type { SheetRow, WorkbookSheet } from "./spreadsheet";
import type { ServicePackageBody } from "./maintenance-package-form";

export const demoPackages = scenario.newModels.map(
  ({ modelCode, categoryName }) => {
    const device = scenario.devices.find(
      (row) => row.modelCode === modelCode && row.withMaintenance,
    );
    if (!device) throw new Error(`Thiếu thiết bị mẫu cho ${modelCode}`);
    const cycle = device.cycle;
    return {
      modelCode,
      categoryName,
      cycle,
      code: `BT-${modelCode}-${cycle}T`,
      count: 12 / cycle,
      price: cycle === 3 ? "1200000" : "600000",
    };
  },
);

export function demoPackageBody(
  item: (typeof demoPackages)[number],
): ServicePackageBody {
  return {
    name: `${item.categoryName} · Bảo trì ${item.cycle} tháng/lần (demo)`,
    durationMonths: 12,
    frequencyUnit: "MONTH",
    frequencyValue: item.cycle,
    occurrenceCount: item.count,
    price: item.price,
    currency: "VND",
    plans: [
      {
        id: crypto.randomUUID(),
        name: "Bảo trì định kỳ",
        occurrences: Array.from({ length: item.count }, (_, i) => i + 1),
        checklist: [
          [
            "SAFETY_CHECK",
            "Kiểm tra an toàn nguồn điện",
            "Kiểm tra dây nguồn và đầu nối trước khi vận hành.",
          ],
          [
            "CLEAN",
            "Vệ sinh và kiểm tra vận hành",
            "Vệ sinh theo hướng dẫn của hãng và chạy thử thiết bị.",
          ],
          [
            "INSPECT",
            "Ghi nhận kết quả",
            "Ghi tình trạng sau bảo trì và các bất thường vào báo cáo.",
          ],
        ].map(([action, title, instructions]) => ({
          id: crypto.randomUUID(),
          action,
          title,
          instructions,
          required: true,
          allowNotApplicable: false,
        })),
      },
    ],
  };
}

const newModels: SheetRow[] = scenario.newModels.map((model) => ({
  ...model,
  policyCode: `BH-${model.modelCode}`,
  policyVersion: "1",
  warrantyStatus: "YES",
  startBasis: "HANDOVER",
  scope: "Lỗi kỹ thuật của thiết bị, linh kiện điện và điều khiển",
  coveredCauses: "Lỗi sản xuất, linh kiện thuộc phạm vi cam kết",
  exclusions:
    "Sử dụng sai hướng dẫn, va đập; vật tư tiêu hao không thuộc cam kết",
  customerTerms:
    "Dữ liệu giả lập dùng demo, không đại diện chính sách thực tế của hãng.",
}));

/** Deliberately separate from seed: three new models plus one seeded duplicate. */
export function catalogueDemoWorkbook(): WorkbookSheet[] {
  const sheets = serviceCatalogueWorkbook(false);
  sheets[0].rows = [
    ...newModels.map((row) => ({ ...row })),
    { ...seededModels[0] },
  ];
  sheets[1].rows = [
    {
      Bước: "1",
      "Nội dung":
        "Sau seed mới: tạo 2 hãng, 1 loại, 3 model; giữ nguyên 1 model. Nhập lại file sẽ không tạo trùng.",
    },
    {
      Bước: "2",
      "Nội dung":
        "Thông báo Đã thêm lô model mới dẫn đến Bàn làm việc. Tạo 3 gói trong sheet Gói cần tạo trước của file 02.",
    },
    {
      Bước: "3",
      "Nội dung":
        "Sau khi có đủ gói, nhập file 02 tại Thiết bị. File 01 không tạo gói, serial hoặc tài khoản khách hàng.",
    },
  ];
  return sheets;
}

/** Six new serials: one known and one new customer, seeded and new models, optional maintenance. */
export function handoverDemoWorkbook(): WorkbookSheet[] {
  const sheets = serviceHandoverWorkbook();
  sheets[0].rows = scenario.customers.map((customer) =>
    Object.fromEntries(
      Object.entries(customer).map(([key, value]) => [key, value ?? ""]),
    ),
  );
  const available: SheetRow[] = [...seededModels, ...newModels];
  const date = "2026-12-12";
  sheets[1].rows = scenario.devices.map((device, index) => {
    const model = available.find((row) => row.modelCode === device.modelCode)!;
    const customer = scenario.customers.find(
      (row) => row.customerCode === device.customerCode,
    )!;
    const leaf = device.locationPath.split(">").at(-1)?.split("|");
    return {
      ...Object.fromEntries(
        [
          "manufacturerCode",
          "manufacturerName",
          "categoryCode",
          "categoryName",
          "modelCode",
          "modelName",
        ].map((key) => [key, model[key]]),
      ),
      batchCode: device.batchCode,
      documentNo: `BB-${device.batchCode}`,
      documentDate: date,
      deliveryMethod: "CUSTOMER_SITE",
      deliveryEvidence: "Biên bản giả lập cho kịch bản demo",
      customerCode: device.customerCode,
      siteCode: customer.siteCode,
      locationCode: leaf?.[1] ?? "",
      locationName: leaf?.[2] ?? "",
      locationPath: device.locationPath,
      displayName: `${model.modelName} · Demo ${index + 1}`,
      serialNumber: String(9120001 + index).padStart(12, "0"),
      assetCode: `DEMO26-${String(index + 1).padStart(3, "0")}`,
      purchaseDate: "2026-12-01",
      actualHandoverDate: date,
      installationDate: date,
      commissionedDate: date,
      sellerHandoverStatus: "DELIVERED",
      warrantySource: "CATALOGUE",
      maintenanceStatus: device.withMaintenance ? "YES" : "NO",
      maintenancePackageCode: device.withMaintenance
        ? `BT-${model.modelCode}-${device.cycle}T`
        : "",
      maintenancePackageRevision: device.withMaintenance ? "1" : "",
    };
  });
  sheets[2].rows = [
    {
      Bước: "1",
      "Nội dung":
        "Nhập file 01, tạo đủ 3 gói mới theo sheet Gói cần tạo trước. Gói TV-SAM-01-3T đã có trong seed.",
    },
    {
      Bước: "2",
      "Nội dung":
        "Đăng nhập Service Manager HCM, Thiết bị > Nhập Excel, kiểm tra rồi xác nhận. Kỳ vọng 6 thiết bị mới, 1 khách hàng mới, 1 khách hàng đã có.",
    },
    {
      Bước: "3",
      "Nội dung":
        "Khách mới customer.new@demo.local chưa có tài khoản. Tenant Admin nhận nhắc tạo tài khoản, mời đúng email rồi khách kích hoạt.",
    },
    {
      Bước: "4",
      "Nội dung":
        "Nếu cơ sở Minh Châu chưa được phân bổ chi nhánh, Tenant Admin gán HCM rồi Service Manager hoàn tất lịch cho cả lô. Không nhập lại thiết bị.",
    },
    {
      Bước: "Lưu ý",
      "Nội dung":
        "5 thiết bị chọn gói, 1 không chọn. Các cấp địa chỉ trống được bỏ qua. Nhập lại cùng serial không tạo trùng.",
    },
  ];
  return [
    ...sheets,
    {
      name: "Gói cần tạo trước",
      headers: [
        "Model",
        "Mã gói",
        "Thời hạn tháng",
        "Chu kỳ tháng",
        "Số lần tự tính",
        "Giá VND",
        "Công việc",
      ],
      rows: demoPackages.map((item) => ({
        Model: item.modelCode,
        "Mã gói": item.code,
        "Thời hạn tháng": "12",
        "Chu kỳ tháng": String(item.cycle),
        "Số lần tự tính": String(item.count),
        "Giá VND": item.price,
        "Công việc":
          "Kiểm tra an toàn nguồn điện; vệ sinh và kiểm tra vận hành; ghi nhận kết quả",
      })),
    },
  ];
}

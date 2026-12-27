import applianceModels from "../../../../../scripts/demo/appliance-catalogue.json";
import type { WorkbookSheet } from "./spreadsheet";

export const customerSiteColumns = [
  "customerCode",
  "customerName",
  "taxCode",
  "customerAddress",
  "siteCode",
  "siteName",
  "siteAddress",
  "contactCode",
  "contactName",
  "contactPosition",
  "contactPhone",
  "contactEmail",
  "handoverContact",
  "customerAdminName",
  "customerAdminEmail",
];
export const equipmentColumns = [
  "batchCode",
  "documentNo",
  "documentDate",
  "deliveryMethod",
  "deliveryEvidence",
  "customerCode",
  "siteCode",
  "locationCode",
  "locationName",
  "locationPath",
  "manufacturerCode",
  "manufacturerName",
  "categoryCode",
  "categoryName",
  "modelCode",
  "modelName",
  "displayName",
  "serialNumber",
  "assetCode",
  "purchaseDate",
  "actualHandoverDate",
  "installationDate",
  "commissionedDate",
  "sellerHandoverStatus",
  "warrantySource",
  "maintenanceStatus",
  "maintenancePackageCode",
  "maintenancePackageRevision",
];

export const modelWarrantyColumns = [
  "manufacturerCode",
  "manufacturerName",
  "categoryCode",
  "categoryName",
  "modelCode",
  "modelName",
  "policyCode",
  "policyVersion",
  "warrantyStatus",
  "startBasis",
  "durationMonths",
  "scope",
  "coveredCauses",
  "exclusions",
  "customerTerms",
];
/** File 1 contains model policies only; maintenance packages are authored in the UI. */
export function serviceCatalogueWorkbook(sample = false): WorkbookSheet[] {
  return [
    {
      name: "Model và bảo hành",
      headers: modelWarrantyColumns,
      rows: sample ? applianceModels : [],
    },
    {
      name: "Hướng dẫn",
      headers: ["Bước", "Nội dung"],
      rows: [
        {
          Bước: "1",
          "Nội dung":
            "Nhập file 01 trên trang Chính sách và gói dịch vụ: hãng → loại → model và bảo hành. Không nhập serial hoặc khách hàng.",
        },
        {
          Bước: "2",
          "Nội dung":
            "Chọn model và tự tạo gói bảo trì: thời hạn, chu kỳ, số lần, giá; kế hoạch chứa công việc/checklist theo từng kỳ.",
        },
        {
          Bước: "3",
          "Nội dung":
            "Sau khi tạo gói, Tenant Admin chọn chi nhánh đại diện đang hoạt động trước khi chọn file 02 để nhập thiết bị.",
        },
        {
          Bước: "Lưu ý",
          "Nội dung":
            "Model và thời hạn trong mẫu là dữ liệu giả lập. Mỗi model chỉ có một dòng bảo hành hiện hành. Phiên bản mới không ghi đè quyền lợi đã chốt.",
        },
      ],
    },
  ];
}
/** File 02 only references saved model policies and manually authored packages. */
export function serviceHandoverWorkbook(): WorkbookSheet[] {
  return [
    { name: "Khách hàng và cơ sở", headers: customerSiteColumns, rows: [] },
    { name: "Thiết bị bàn giao", headers: equipmentColumns, rows: [] },
    {
      name: "Hướng dẫn",
      headers: ["Bước", "Nội dung"],
      rows: [
        {
          Bước: "1",
          "Nội dung":
            "Nhập file 01 và tạo gói bảo trì trước khi nhập thiết bị. Tenant Admin chọn chi nhánh đại diện đang hoạt động trên màn hình trước khi chọn file 02. Mỗi file chỉ dùng cho một chi nhánh bán.",
        },
        {
          Bước: "2",
          "Nội dung":
            "Mỗi cơ sở một dòng. Với khách mới, nhập customerAdminName và customerAdminEmail của một người đại diện duy nhất cho toàn bộ cơ sở. Quản lý cơ sở được phân công sau.",
        },
        {
          Bước: "3",
          "Nội dung":
            "maintenancePackageCode và maintenancePackageRevision phải khớp gói của model. Để trống cả hai nếu không chọn bảo trì. Không nhập lại thời hạn, chu kỳ, giá hoặc checklist trong file này.",
        },
        {
          Bước: "Vị trí",
          "Nội dung":
            "Bàn giao tại cơ sở cần locationCode và vị trí lắp đặt. Để tạo cây vị trí, ghi locationPath dạng BUILDING|A|Tòa A>ROOM|P101|Phòng 101.",
        },
        {
          Bước: "Sau khi nhập",
          "Nội dung":
            "Kiểm tra khách hàng, cơ sở sử dụng và chi nhánh phụ trách. Nhập thiết bị không tạo yêu cầu dịch vụ. Khách hàng có thể gửi yêu cầu trực tiếp hoặc chuyển báo lỗi cho nhà cung cấp.",
        },
      ],
    },
  ];
}

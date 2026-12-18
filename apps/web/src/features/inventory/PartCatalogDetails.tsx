import { ServiceCard, ServiceFacts } from "../workspace/ServiceDetailUI";


type PartDetails = {
  sku: string;
  name: string;
  unit: string;
  allowFractional: boolean;
  description: string | null;
  id: string;
  groupName?: string;
  manufacturer?: string;
  manufacturerCode?: string;
  specifications?: string;
  compatibleModels?: string[];
};
export function PartCatalogDetails({
  part,
  models,
}: {
  part: PartDetails;
  models: { items: { id: string; name: string; modelCode: string }[]; loading: boolean; error: boolean };
}) {
  return (
    <>
      <ServiceCard title="Thông tin phụ tùng">
        <ServiceFacts
          items={[
            { label: "Nhóm phụ tùng", value: part.groupName || "Chưa bổ sung" },
            { label: "Hãng sản xuất", value: part.manufacturer || "Chưa bổ sung" },
            { label: "Mã linh kiện của hãng", value: part.manufacturerCode || "Chưa bổ sung" },
            { label: "Thông số phân biệt", value: part.specifications || "Chưa bổ sung" },
            { label: "Đơn vị tính", value: part.unit },
            { label: "Cho phép số lượng lẻ", value: part.allowFractional ? "Có" : "Không" },
            ...(part.description ? [{ label: "Mô tả", value: part.description }] : []),
          ]}
        />
      </ServiceCard>
      <ServiceCard title="Model tương thích" description="Theo dữ liệu từ phiếu nhập phụ tùng">
        {!part.compatibleModels?.length ? (
          <p>Chưa khai báo model tương thích.</p>
        ) : models.loading ? (
          <p role="status">Đang tải model…</p>
        ) : models.error ? (
          <p role="alert">Không tải được danh mục model.</p>
        ) : (
          <ul className="inventory-model-chips">
            {part.compatibleModels.map((id) => {
              const model = models.items.find((item) => item.id === id);
              return (
                <li key={id}>
                  {model ? `${model.modelCode} · ${model.name}` : "Không tìm thấy model trong danh mục"}
                </li>
              );
            })}
          </ul>
        )}
      </ServiceCard>
    </>
  );
}

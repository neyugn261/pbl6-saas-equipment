import { useRef, useState, type FormEvent } from "react";
import { Wrench } from "lucide-react";
import { api } from "../../api/client";
import { getSessionGeneration, useSession } from "../../auth/session";
import { AdminDialog } from "../../routes/administration-ui";
import { useDirectory, errorText } from "../../routes/registration-data";
import "./maintenance-and-skills.css";

type Skill = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
};
type Entry = { skillId: string; level: number | null };
export default function TechnicianSkillsButton({
  technicianId,
  name,
  onSaved,
}: {
  technicianId: string;
  name?: string;
  onSaved: () => void;
}) {
  const { profile } = useSession();
  const [open, setOpen] = useState(false);
  if (
    !profile?.roles.some((r) => r === "TENANT_ADMIN" || r === "SERVICE_MANAGER")
  )
    return null;
  return (
    <>
      <button
        type="button"
        className="ws-button ws-button--secondary technician-skills-trigger"
        onClick={() => setOpen(true)}
      >
        <Wrench size={14} aria-hidden="true" /> Cập nhật kỹ năng
      </button>
      {open && (
        <SkillsDialog
          key={technicianId + getSessionGeneration()}
          technicianId={technicianId}
          name={name}
          close={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            onSaved();
          }}
        />
      )}
    </>
  );
}
function SkillsDialog({
  technicianId,
  name,
  close,
  onSaved,
}: {
  technicianId: string;
  name?: string;
  close: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const catalogue = useDirectory<Skill[]>("workorders", "/skills");
  const profile = useDirectory<{ skills: Entry[] }>(
    "workorders",
    "/technicians/" + technicianId,
  );
  const loading = catalogue.loading || profile.loading;
  const error = catalogue.error || profile.error;
  return (
    <AdminDialog
      title="Kỹ năng & lĩnh vực thiết bị"
      description={name}
      close={close}
      busy={busy}
      className="technician-skills-dialog"
    >
      {loading ? (
        <p className="management-editor-message" role="status">
          Đang tải kỹ năng…
        </p>
      ) : error ? (
        <p className="management-editor-message" role="alert">
          {error}
        </p>
      ) : (
        <SkillsForm
          technicianId={technicianId}
          initial={profile.value?.skills ?? []}
          catalogue={catalogue.value ?? []}
          onBusy={setBusy}
          close={close}
          onSaved={onSaved}
        />
      )}
    </AdminDialog>
  );
}
function SkillsForm({
  technicianId,
  initial,
  catalogue,
  onBusy,
  close,
  onSaved,
}: {
  technicianId: string;
  initial: Entry[];
  catalogue: Skill[];
  onBusy: (busy: boolean) => void;
  close: () => void;
  onSaved: () => void;
}) {
  const [options, setOptions] = useState(catalogue);
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Record<string, number | null>>(() =>
    Object.fromEntries(initial.map((x) => [x.skillId, x.level])),
  );
  const [search, setSearch] = useState("");
  const [busy, updateBusy] = useState(false);
  function setBusy(value: boolean) {
    updateBusy(value);
    onBusy(value);
  }
  const [error, setError] = useState("");
  const [newSkill, setNewSkill] = useState({
    code: "",
    name: "",
    description: "",
  });
  const lock = useRef(false);
  const generation = getSessionGeneration();
  const visible = options.filter((x) =>
    [x.code, x.name, x.description]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase("vi")
      .includes(search.trim().toLocaleLowerCase("vi")),
  );
  async function save(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await api.workorders("/technicians/" + technicianId + "/skills", {
        method: "PUT",
        body: Object.entries(selected).map(([skillId, level]) => ({
          skillId,
          level,
        })),
      });
      if (generation === getSessionGeneration()) onSaved();
    } catch (e) {
      if (generation === getSessionGeneration()) setError(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function create(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const created = await api.workorders<Skill>("/skills", {
        method: "POST",
        body: {
          code: newSkill.code.trim().toUpperCase(),
          name: newSkill.name.trim(),
          description: newSkill.description.trim() || null,
        },
      });
      if (generation !== getSessionGeneration()) return;
      setSelected((old) =>
        Object.keys(old).length < 50 ? { ...old, [created.id]: null } : old,
      );
      setNewSkill({ code: "", name: "", description: "" });
      setOptions((old) => [...old, created]);
      setSearch("");
      setNotice(
        "Đã thêm vào danh mục. Bấm Lưu kỹ năng để áp dụng lựa chọn cho kỹ thuật viên.",
      );
    } catch (e) {
      if (generation === getSessionGeneration()) setError(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="management-editor-body">
      <p>
        Ghi nhận lĩnh vực thiết bị mà kỹ thuật viên có thể xử lý, ví dụ điều
        hòa, máy lọc nước hoặc thiết bị lạnh. Kỹ năng dùng để tra cứu và chuẩn
        bị phân công.
      </p>
      {error && (
        <p className="management-editor-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <form onSubmit={save}>
        <fieldset disabled={busy} className="management-editor-fields">
          <label>
            Tìm kỹ năng
            <input
              type="search"
              maxLength={100}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tên lĩnh vực, mã kỹ năng…"
            />
          </label>
          <p className="technician-skills-count">
            Đã chọn {Object.keys(selected).length}/50 kỹ năng
          </p>
          <div className="technician-skill-options">
            {visible.map((skill) => {
              const checked = Object.hasOwn(selected, skill.id);
              return (
                <div className="technician-skill-option" key={skill.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!checked && Object.keys(selected).length >= 50}
                      onChange={(e) =>
                        setSelected((old) => {
                          const next = { ...old };
                          if (e.target.checked) next[skill.id] = null;
                          else delete next[skill.id];
                          return next;
                        })
                      }
                    />
                    <span>
                      <strong>{skill.name}</strong>
                      <small>
                        {skill.code}
                        {skill.description ? " · " + skill.description : ""}
                      </small>
                    </span>
                  </label>
                  <select
                    aria-label={"Mức kỹ năng " + skill.name}
                    disabled={!checked}
                    value={selected[skill.id] ?? ""}
                    onChange={(e) =>
                      setSelected((old) => ({
                        ...old,
                        [skill.id]: e.target.value
                          ? Number(e.target.value)
                          : null,
                      }))
                    }
                  >
                    <option value="">Chưa xếp mức</option>
                    {[1, 2, 3, 4, 5].map((level) => (
                      <option key={level} value={level}>
                        Mức {level}/5
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
            {!visible.length && (
              <p>
                {options.length
                  ? "Không tìm thấy kỹ năng phù hợp."
                  : "Chưa có danh mục kỹ năng. Bạn có thể thêm lĩnh vực bên dưới."}
              </p>
            )}
          </div>
          <div className="management-editor-actions">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              onClick={close}
            >
              Hủy
            </button>
            <button className="ws-button">
              {busy ? "Đang lưu…" : "Lưu kỹ năng"}
            </button>
          </div>
        </fieldset>
      </form>
      <details className="technician-skill-create">
        <summary>Thêm kỹ năng / lĩnh vực thiết bị</summary>
        <form onSubmit={create}>
          <fieldset disabled={busy} className="management-editor-fields">
            <div className="management-editor-grid">
              <label>
                Mã kỹ năng
                <input
                  required
                  pattern="[A-Z0-9][A-Z0-9_-]{0,49}"
                  maxLength={50}
                  placeholder="DIEU_HOA"
                  value={newSkill.code}
                  onChange={(e) =>
                    setNewSkill({
                      ...newSkill,
                      code: e.target.value.toUpperCase(),
                    })
                  }
                />
              </label>
              <label>
                Tên lĩnh vực
                <input
                  required
                  maxLength={100}
                  placeholder="Điều hòa dân dụng"
                  value={newSkill.name}
                  onChange={(e) =>
                    setNewSkill({ ...newSkill, name: e.target.value })
                  }
                />
              </label>
            </div>
            <label>
              Mô tả phạm vi
              <textarea
                rows={2}
                maxLength={2000}
                placeholder="Loại máy, công việc hoặc chuyên môn có thể đảm nhận"
                value={newSkill.description}
                onChange={(e) =>
                  setNewSkill({ ...newSkill, description: e.target.value })
                }
              />
            </label>
            <button className="ws-button ws-button--secondary">
              Thêm vào danh mục
            </button>
          </fieldset>
        </form>
      </details>
    </div>
  );
}

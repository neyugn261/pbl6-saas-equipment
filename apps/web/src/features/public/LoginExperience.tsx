import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ClipboardList,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import "./public.css";
import "./login.css";

export default function LoginExperience({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.title = "Servio — Đăng nhập";
  }, []);
  return (
    <div className="public-site public-auth">
      <a className="public-skip" href="#public-auth-main">
        Đến phần đăng nhập
      </a>
      <header className="public-auth-header">
        <Link className="public-logo" to="/" aria-label="Servio — Trang chủ">
          <span>
            <Wrench size={23} aria-hidden="true" />
          </span>
          servio
        </Link>
        <nav aria-label="Liên kết đăng nhập">
          <Link to="/pricing">
            Khám phá các gói <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
          <Link to="/">
            <ArrowLeft size={15} aria-hidden="true" /> Về trang chủ
          </Link>
        </nav>
      </header>
      <main id="public-auth-main" className="public-auth-layout">
        <section
          className="public-auth-story"
          aria-labelledby="public-auth-story-title"
        >
          <span className="public-eyebrow">DỊCH VỤ TỐT. KẾT NỐI VẸN TOÀN.</span>
          <h2 id="public-auth-story-title">
            Cùng một thiết bị.
            <br />
            Trọn một <em>hành trình.</em>
          </h2>
          <p>
            Kết nối đội ngũ, thiết bị và khách hàng trong một không gian phục vụ
            sau bán hàng.
          </p>
          <div
            className="public-auth-journey"
            aria-label="Hành trình dịch vụ trên Servio"
          >
            <div className="public-auth-journey-top">
              <span>
                <Wrench size={16} aria-hidden="true" /> servio / HỒ SƠ DỊCH VỤ
              </span>
              <span className="public-auth-connected">Được kết nối</span>
            </div>
            <ol>
              <li>
                <span>
                  <ClipboardList size={17} aria-hidden="true" />
                </span>
                <div>
                  <strong>Tiếp nhận rõ ràng</strong>
                  <small>Thông tin đúng máy, đúng khách hàng.</small>
                </div>
              </li>
              <li>
                <span>
                  <Wrench size={17} aria-hidden="true" />
                </span>
                <div>
                  <strong>Phối hợp xuyên suốt</strong>
                  <small>Điều phối, xử lý và ghi nhận kết quả.</small>
                </div>
              </li>
              <li>
                <span>
                  <Check size={17} aria-hidden="true" />
                </span>
                <div>
                  <strong>Lịch sử được giữ lại</strong>
                  <small>Để lần phục vụ sau có đủ thông tin.</small>
                </div>
              </li>
            </ol>
          </div>
          <p className="public-auth-trust">
            <ShieldCheck size={18} aria-hidden="true" />
            <span>
              Không gian và quyền truy cập theo doanh nghiệp, vai trò của bạn.
            </span>
          </p>
        </section>
        <section
          className="public-auth-form-surface"
          aria-label="Đăng nhập tài khoản"
        >
          {children}
        </section>
      </main>
      <footer className="public-auth-footer">
        <span>Servio · Nền tảng dịch vụ sau bán hàng</span>
        <span>
          Doanh nghiệp mới?{" "}
          <Link to="/register">
            Trao đổi nhu cầu sử dụng{" "}
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </span>
      </footer>
    </div>
  );
}

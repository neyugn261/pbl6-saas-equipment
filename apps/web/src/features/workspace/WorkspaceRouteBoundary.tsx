import { Component, type ReactNode } from "react";

/** A route bundle can fail independently of the data API (offline/new deployment). */
export default class WorkspaceRouteBoundary extends Component<
  { children: ReactNode; routeKey: string },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(previous: Readonly<{ routeKey: string }>) {
    if (this.state.failed && previous.routeKey !== this.props.routeKey) {
      this.setState({ failed: false });
    }
  }
  render() {
    return this.state.failed ? (
      <section className="route-load-error" role="alert">
        <h2>Chưa mở được trang này</h2>
        <p>
          Bạn có thể chuyển sang mục khác hoặc tải lại trang. Khi tải lại,
          bạn có thể phải nhập lại nội dung chưa lưu.
        </p>
        <button
          type="button"
          className="ws-button"
          onClick={() => window.location.reload()}
        >
          Tải lại trang
        </button>
      </section>
    ) : (
      this.props.children
    );
  }
}

import test from "node:test";
import assert from "node:assert/strict";
import { webTab, hooks } from "./helpers/web-tab.mjs";

test("a failed screen releases the next navigation without resetting a healthy screen", () => {
  class Component {
    setState(next) { this.state = next; }
  }
  const { default: Boundary } = webTab().load(
    "features/workspace/WorkspaceRouteBoundary.tsx",
    { react: { Component }, "react/jsx-runtime": hooks().jsx },
  );
  const boundary = new Boundary();
  boundary.props = { routeKey: "requests", children: "requests" };
  boundary.state = Boundary.getDerivedStateFromError();
  boundary.componentDidUpdate(boundary.props);
  assert.equal(boundary.render().props.role, "alert");
  const previous = boundary.props;
  boundary.props = { routeKey: "dashboard", children: "dashboard" };
  boundary.componentDidUpdate(previous);
  assert.equal(boundary.render(), "dashboard");
});

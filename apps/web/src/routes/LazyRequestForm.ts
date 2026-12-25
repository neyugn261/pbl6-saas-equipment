import { lazy } from "react";

export const RequestForm = lazy(() =>
  import("./NewServiceRequest").then((module) => ({
    default: module.RequestForm,
  })),
);

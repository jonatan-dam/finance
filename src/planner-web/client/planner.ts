// Entry file of the planner page's client scripts (src/planner-web/SPEC.md § Interactive pages, Client
// scripts; T039), served as /client/planner.js. The only client file that refers to browser globals:
// it hands them to startPlannerClient and does nothing else.

import { startPlannerClient } from "./index.js";
import type { DocumentLike, FormLike, LeaveEventLike } from "./types.js";

// The root tsconfig has no DOM library; these declarations describe the browser's globals by the
// client's structural types. They are types only and vanish from the served JavaScript.
declare const document: DocumentLike;
declare const FormData: new (form: FormLike) => object;
declare const addEventListener: (
  type: "beforeunload",
  listener: (event: LeaveEventLike) => void,
) => void;

startPlannerClient({
  document,
  fetch: (path, init) => fetch(path, init),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => {
    clearTimeout(handle as Parameters<typeof clearTimeout>[0]);
  },
  formBody: (form) =>
    new URLSearchParams(new FormData(form) as unknown as Record<string, string>).toString(),
  addLeaveListener: (listener) => {
    addEventListener("beforeunload", listener);
  },
});

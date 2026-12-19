// The requests of the planner page's client scripts (src/planner-web/SPEC.md § Interactive pages, Client
// scripts; T039), used by the preview panel and by the live updates (T046).

import type { PreviewResponse } from "../wire.js";
import { asPreviewResponse } from "./render.js";
import type { ClientEnv, ElementLike, FetchInitLike, FormLike, ResponseLike } from "./types.js";

/** Wait after the last input before a preview request. */
export const PREVIEW_DELAY_MS = 300;

/** The options every request uses. */
const OPTIONS = { credentials: "same-origin", cache: "no-store", redirect: "error" } as const;

/** Only a path on this origin: one slash then path characters (never two slashes, a backslash or a scheme). */
const OWN_PATH = /^\/(?![/\\])[\w\-./]*$/;

export const ownPath = (path: string | null): path is string =>
  path !== null && OWN_PATH.test(path);

/** The named controls of a form, in document order. */
export const controls = (form: ElementLike): ElementLike[] =>
  Array.from(form.querySelectorAll("[name]"));

/** The answer's JSON body as a `PreviewResponse`, or null when it is not one. */
async function readAnswer(response: ResponseLike): Promise<PreviewResponse | null> {
  const type = response.headers.get("content-type") ?? "";
  if (!/^application\/json\s*(?:;|$)/i.test(type)) return null;
  return asPreviewResponse(await response.json());
}

/** Sends a request; null when it fails or its answer cannot be used. */
const answerTo = (
  env: ClientEnv,
  path: string,
  init: FetchInitLike,
): Promise<PreviewResponse | null> =>
  env
    .fetch(path, init)
    .then(readAnswer)
    .catch(() => null);

export const getAnswer = (env: ClientEnv, path: string): Promise<PreviewResponse | null> =>
  answerTo(env, path, { method: "GET", ...OPTIONS });

/** Posts the form's fields as they are now, with the form's own CSRF token in the header. */
export function postAnswer(
  env: ClientEnv,
  path: string,
  form: FormLike,
): Promise<PreviewResponse | null> {
  const csrf = controls(form).find((e) => e.getAttribute("name") === "csrf");
  return answerTo(env, path, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
      "x-csrf-token": csrf?.getAttribute("value") ?? "",
    },
    body: env.formBody(form),
    ...OPTIONS,
  });
}

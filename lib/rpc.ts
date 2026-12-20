// How the browser changes a thread's annotations: through the plugin's server,
// the only writer of the list. bb keeps the list as one value, so two writers
// (two windows, or a window and the server) would drop each other's changes.
import { z } from "zod";
import type { Annotation, NewAnnotation } from "./feedback";

export type AnnotationPatch = Partial<Pick<Annotation, "picks" | "text" | "skipped">>;

// The calls run between the plugin's own two halves: an object is checked to be one, its fields by the types.
const object = <T extends object>() => z.custom<T>((value) => typeof value === "object" && value !== null);
const done = z.object({ ok: z.literal(true) });

export const annotationContract = {
  add: { input: z.object({ threadId: z.string(), annotation: object<NewAnnotation>() }), output: object<Annotation>() },
  update: { input: z.object({ threadId: z.string(), id: z.string(), patch: object<AnnotationPatch>() }), output: done },
  remove: { input: z.object({ threadId: z.string(), id: z.string() }), output: done },
};

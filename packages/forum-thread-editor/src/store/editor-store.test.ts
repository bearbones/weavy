import { expect, it } from "vitest";
import sampleProject from "@/fixtures/sample-project.json";
import type { Asset } from "@/types";
import { migrateProject } from "@/utils/migrate";
import { useEditorStore } from "./editor-store";

it("forgets who edited a post when that user is deleted", () => {
  const store = useEditorStore.getState();
  store.loadProject(migrateProject<Asset>(structuredClone(sampleProject)));
  const before = useEditorStore.getState().project.posts;
  expect(before["p-3"]?.editedByUserId).toBe("u-ghost");

  // A user who still has posts cannot be deleted, so hand theirs over first.
  store.reassignAuthor("p-3", "u-eris");
  store.deleteUser("u-ghost");

  const { users, posts } = useEditorStore.getState().project;
  expect(users["u-ghost"]).toBeUndefined();
  expect(posts["p-3"]).not.toHaveProperty("editedByUserId");
  expect(posts["p-3"]?.body).toBe(before["p-3"]?.body);
  expect(Object.keys(posts)).toEqual(Object.keys(before));
});

import { expect, it } from "vitest";
import sampleProject from "@/fixtures/sample-project.json";
import type { Asset } from "@/types";
import { migrateProject } from "@/utils/migrate";
import { createEmptyProject, useEditorStore } from "./editor-store";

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

it("keeps a shared avatar until the last user referencing it is deleted", () => {
  const avatar: Asset = {
    id: "badge",
    filename: "badge.gif",
    mimeType: "image/gif",
    dataUrl: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
  };
  const store = useEditorStore.getState();
  store.loadProject({
    ...createEmptyProject(),
    assets: { badge: avatar },
    users: {
      a: { id: "a", name: "Alice", avatarAssetId: avatar.id },
      b: { id: "b", name: "Bob", avatarAssetId: avatar.id },
    },
  });

  store.deleteUser("a");
  const { users, assets } = useEditorStore.getState().project;
  expect(users.a).toBeUndefined();
  expect(users.b?.avatarAssetId).toBe(avatar.id);
  expect(assets.badge).toEqual(avatar);

  store.deleteUser("b");
  expect(useEditorStore.getState().project.assets.badge).toBeUndefined();
});

it("deletes the active thread and its posts while keeping other threads accessible", () => {
  const store = useEditorStore.getState();
  store.loadProject(migrateProject<Asset>(structuredClone(sampleProject)));
  const draft = store.createThread("Draft");
  const authorId = "u-eris";
  store.createPost({ authorId, body: "First draft" });
  const reply = store.createPost({ authorId, body: "Correction" });
  store.setEditingPostId(reply);

  store.deleteThread(draft);

  const { project, currentThreadId, editingPostId } = useEditorStore.getState();
  expect(project.threadOrder).toEqual(sampleProject.threadOrder);
  expect(project.threadOrder).toContain(currentThreadId);
  expect(project.threads).toEqual(sampleProject.threads);
  expect(project.posts).toEqual(sampleProject.posts);
  expect(editingPostId).toBeNull();
});

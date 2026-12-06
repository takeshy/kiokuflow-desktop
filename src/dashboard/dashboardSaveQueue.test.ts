import { expect, test, vi } from "vitest";
import { createDashboardSaveQueue } from "./dashboardSaveQueue";

test("leaving a dashboard drains an in-flight autosave and the latest edit in order", async () => {
  const queue = createDashboardSaveQueue();
  const written: string[] = [];
  let finish!: () => void;
  const first = queue.schedule(() => new Promise<void>(resolve => {
    finish = () => { written.push("first"); resolve(); };
  }), 450, vi.fn());
  const leaving = queue.flush();
  await Promise.resolve();
  first();
  const second = queue.schedule(async () => { written.push("latest"); }, 450, vi.fn());
  const alsoLeaving = queue.flush();
  expect(written).toEqual([]);
  finish();
  await Promise.all([leaving, alsoLeaving]);
  second();
  expect(written).toEqual(["first", "latest"]);
});

test("a failed final save can be retried without another edit", async () => {
  const queue = createDashboardSaveQueue();
  const write = vi.fn().mockRejectedValueOnce(new Error("disk unavailable")).mockResolvedValueOnce(undefined);
  const cancel = queue.schedule(write, 450, vi.fn());
  await expect(queue.flush()).rejects.toThrow("disk unavailable");
  await queue.flush();
  cancel();
  expect(write).toHaveBeenCalledTimes(2);
});

test("navigation waits for a file selected during a dashboard save and persists the selection", async () => {
  const queue = createDashboardSaveQueue();
  let finishWrite!: () => void;
  let finishSelection!: () => void;
  const saved: string[] = [];
  const cancelFirst = queue.schedule(async () => {
    await new Promise<void>(resolve => { finishWrite = resolve; });
    saved.push("before selection");
  }, 450, vi.fn());
  let pendingSelection: Promise<void> | undefined;
  let cancelSelected: (() => void) | undefined;
  const flushFiles = vi.fn(async () => { await pendingSelection; });
  const leaving = queue.flush(flushFiles);
  await vi.waitFor(() => expect(finishWrite).toBeTypeOf("function"));
  pendingSelection = new Promise<void>(resolve => { finishSelection = resolve; }).then(() => {
    cancelSelected = queue.schedule(async () => { saved.push("selected file"); }, 450, vi.fn());
  });
  finishWrite();
  await vi.waitFor(() => expect(flushFiles).toHaveBeenCalledTimes(2));
  expect(saved).toEqual(["before selection"]);
  finishSelection();
  await leaving;
  expect(saved).toEqual(["before selection", "selected file"]);
  cancelFirst();
  cancelSelected?.();
});

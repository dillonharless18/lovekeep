import { uploadUnderWay } from "./upload-under-way";

describe("uploadUnderWay", () => {
  it("holds an upload until it ends", async () => {
    let finish = () => {};
    const upload = uploadUnderWay.during(new Promise<void>((resolve) => (finish = resolve)));
    const ended = uploadUnderWay.ended();
    expect(uploadUnderWay.isOne()).toBe(true);

    finish();
    await ended;

    expect(uploadUnderWay.isOne()).toBe(false);
    await upload;
  });

  it("ends when the upload throws, which still reaches whoever started it", async () => {
    const upload = uploadUnderWay.during(Promise.reject(new Error("The phone lost the file")));
    const ended = uploadUnderWay.ended();

    await expect(upload).rejects.toThrow("The phone lost the file");
    await expect(ended).resolves.toBeUndefined();
    expect(uploadUnderWay.isOne()).toBe(false);
  });

  it("has nothing to wait for with no upload", async () => {
    expect(uploadUnderWay.isOne()).toBe(false);
    await expect(uploadUnderWay.ended()).resolves.toBeUndefined();
  });
});

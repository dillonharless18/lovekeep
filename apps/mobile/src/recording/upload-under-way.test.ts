import { uploadUnderWay } from "./upload-under-way";

const heldUpload = () => {
  let finish = () => {};
  const upload = uploadUnderWay.during(new Promise<void>((resolve) => (finish = resolve)));
  return {
    ends: () => {
      finish();
      return upload;
    },
  };
};

describe("uploadUnderWay", () => {
  afterEach(() => uploadUnderWay.release());

  it("holds an upload until it ends", async () => {
    const upload = heldUpload();
    const ended = uploadUnderWay.ended();
    expect(uploadUnderWay.isOne()).toBe(true);

    await upload.ends();
    await ended;

    expect(uploadUnderWay.isOne()).toBe(false);
  });

  it.each(["older", "newer"] as const)("holds two uploads until both end, the %s one first", async (first) => {
    const older = heldUpload();
    const newer = heldUpload();
    const [endsFirst, endsLast] = first === "older" ? [older, newer] : [newer, older];

    await endsFirst.ends();
    expect(uploadUnderWay.isOne()).toBe(true);
    await endsLast.ends();

    expect(uploadUnderWay.isOne()).toBe(false);
  });

  it("holds a newer upload when one released before it ends", async () => {
    const released = heldUpload();
    uploadUnderWay.release();
    expect(uploadUnderWay.isOne()).toBe(false);
    const newer = heldUpload();

    await released.ends();
    expect(uploadUnderWay.isOne()).toBe(true);
    await newer.ends();

    expect(uploadUnderWay.isOne()).toBe(false);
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

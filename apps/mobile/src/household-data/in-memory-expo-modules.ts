const contentsByFileName = new Map<string, string>();
const shared: { readonly name: string; readonly contents: string }[] = [];
let sharingAvailable = true;
let shareFailure: Error | undefined;

class Directory {
  list(): (Directory | File)[] {
    return [...contentsByFileName.keys()].map((name) => new File(this, name));
  }
}

class File {
  readonly name: string;

  constructor(_directory: Directory, name: string) {
    this.name = name;
  }

  get uri() {
    return `file:///cache/${this.name}`;
  }

  get exists() {
    return contentsByFileName.has(this.name);
  }

  create(options: { readonly overwrite?: boolean } = {}) {
    if (contentsByFileName.has(this.name) && !options.overwrite) throw new Error(`${this.name} exists`);
    contentsByFileName.set(this.name, "");
  }

  async write(contents: string) {
    contentsByFileName.set(this.name, contents);
  }

  delete() {
    if (!contentsByFileName.delete(this.name)) throw new Error(`${this.name} doesn't exist`);
  }
}

export const fileSystem = { File, Directory, Paths: { cache: new Directory() } };

export const sharing = {
  isAvailableAsync: async () => sharingAvailable,
  shareAsync: async (uri: string) => {
    if (shareFailure) throw shareFailure;
    const name = uri.slice("file:///cache/".length);
    shared.push({ name, contents: contentsByFileName.get(name) ?? "" });
  },
};

export const standIn = {
  reset: () => {
    contentsByFileName.clear();
    shared.length = 0;
    sharingAvailable = true;
    shareFailure = undefined;
  },
  putInCache: (name: string, contents: string) => {
    contentsByFileName.set(name, contents);
  },
  cacheFileNames: () => [...contentsByFileName.keys()],
  shared: () => [...shared],
  setSharingAvailable: (value: boolean) => {
    sharingAvailable = value;
  },
  failShares: (error: Error) => {
    shareFailure = error;
  },
};

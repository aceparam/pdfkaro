// One import per page load (add-page-placement, design decision 8). If the import were started in an effect and
// `React.lazy` also called `import()`, a failed first fetch would be tried again only when the component is drawn,
// which for the page placer happens only for a file that reads: a request difference that would tell the host the
// file was readable. So the promise is made once, at the first start, and the import function is never called again,
// even after it fails; the lazy component wraps the same promise. A plain function, tested in Node.

export type LoadOnce<T> = {
  /** Starts the import the first time; every later call gives the same promise, fulfilled or rejected. */
  start(): Promise<T>;
  /** Whether it has been started. */
  readonly started: boolean;
  /** Whether it was started and failed. */
  readonly failed: boolean;
};

export function loadOnce<T>(load: () => Promise<T>): LoadOnce<T> {
  let promise: Promise<T> | null = null;
  let failed = false;
  return {
    start() {
      if (promise === null) {
        promise = load();
        promise.catch(() => {
          failed = true;
        });
      }
      return promise;
    },
    get started() {
      return promise !== null;
    },
    get failed() {
      return failed;
    },
  };
}

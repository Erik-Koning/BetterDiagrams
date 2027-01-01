/** A worker built into the file that asks for it, so that it needs no address of its own in a host's build. */
declare module "*?worker&inline" {
  const InlineWorker: new (options?: { name?: string }) => Worker;
  export default InlineWorker;
}

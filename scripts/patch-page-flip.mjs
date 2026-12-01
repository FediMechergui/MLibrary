import { readFileSync, writeFileSync } from "node:fs";

// page-flip 2.0.7 starts a perpetual RAF loop and, with useMouseEvents=false,
// leaves its window resize listener registered when destroy() is called.
// Patch both published entry points; fail closed when the pinned code changes.
const root = new URL("../node_modules/page-flip/", import.meta.url);
const version = JSON.parse(
  readFileSync(new URL("package.json", root), "utf8"),
).version;
if (version !== "2.0.7")
  throw Error(
    "Review the page-flip lifecycle patch before upgrading the dependency.",
  );
const changes = [
  [
    "start(){this.update();const t=e=>{this.render(e),requestAnimationFrame(t)};requestAnimationFrame(t)}",
    "start(){this.stop();this.update();this.__mlibraryRunning=true;const t=e=>{if(!this.__mlibraryRunning)return;this.render(e);if(this.__mlibraryRunning)this.__mlibraryFrame=requestAnimationFrame(t)};this.__mlibraryFrame=requestAnimationFrame(t)}stop(){this.__mlibraryRunning=false;cancelAnimationFrame(this.__mlibraryFrame);this.animation=null;this.leftPage=null;this.rightPage=null;this.flippingPage=null;this.bottomPage=null}",
    1,
  ],
  [
    "destroy(){this.ui.destroy(),this.block.remove()}",
    "destroy(){if(this.__mlibraryDestroyed)return;this.__mlibraryDestroyed=true;this.render&&this.render.stop();this.pages&&this.pages.destroy();this.ui&&this.ui.destroy();this.block.remove()}",
    1,
  ],
  [
    "destroy(){this.app.getSettings().useMouseEvents&&this.removeHandlers(),this.distElement.remove(),this.wrapper.remove()}",
    "destroy(){this.removeHandlers(),this.distElement.remove(),this.wrapper.remove()}",
    1,
  ],
  [
    'setTimeout(()=>{this.ui.update(),this.trigger("init"',
    'setTimeout(()=>{if(this.__mlibraryDestroyed)return;this.ui.update(),this.trigger("init"',
    2,
  ],
];
const outputs = ["page-flip.browser.js", "page-flip.module.js"].map((name) => {
  const file = new URL(`dist/js/${name}`, root);
  let contents = readFileSync(file, "utf8");
  for (const [before, after, count] of changes) {
    if (contents.split(after).length - 1 === count) continue;
    if (contents.split(before).length - 1 !== count)
      throw Error(
        `Unexpected page-flip build in ${name}; lifecycle patch was not applied.`,
      );
    contents = contents.replaceAll(before, after);
  }
  return [file, contents];
});
for (const [file, contents] of outputs) writeFileSync(file, contents);
console.log(
  "page-flip 2.0.7: verified cancellable render loop and listener cleanup.",
);

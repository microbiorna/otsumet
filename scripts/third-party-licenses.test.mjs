import assert from "node:assert/strict";
import { test } from "node:test";
import { untar } from "./lib/crates.mjs";
import { compose, missing } from "./lib/notices.mjs";

const pkg = (name, ...texts) => ({ name, version: "1.0", license: "MIT", url: `https://example.org/${name}`, texts });
const sections = [{ title: "App", packages: [pkg("b", "Copyright Ada\nMIT terms"), pkg("a", "Copyright  Ada\r\nMIT terms\r\n", "Notice")] }, { title: "Engine", packages: [pkg("c", "Copyright Grace\nMIT terms")] }];

test("a shared text is printed once and every package points to it", () => {
  const out = compose({ heading: "H", intro: "I", sections });
  assert.equal(out.match(/Copyright +Ada/g).length, 1);
  assert.match(out, /Text 1, for a, b\n/);
  assert.match(out, /a 1\.0\n {4}MIT\. Text 1, 2\.\n {4}https:\/\/example\.org\/a\nb 1\.0\n {4}MIT\. Text 1\./);
  assert.match(out, /Text 3, for c\n=+\n\nCopyright Grace\nMIT terms\n$/);
  assert.ok(!out.includes("\r"));
});

test("texts that differ only in the copyright holder stay apart", () => {
  assert.match(compose({ heading: "H", intro: "I", sections }), /Copyright Grace/);
});

test("a package with no text, or an empty one, is reported", () => {
  assert.deepEqual(missing(sections), []);
  assert.deepEqual(missing([{ title: "App", packages: [pkg("x"), pkg("y", " \n"), pkg("z", "MIT")] }]), ["x 1.0", "y 1.0"]);
});

test("only top-level files are read from a crate", () => {
  const entry = (name, body) => {
    const head = Buffer.alloc(512);
    head.write(name, 0);
    head.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
    head.write("0", 156);
    return Buffer.concat([head, Buffer.from(body), Buffer.alloc((512 - (body.length % 512)) % 512)]);
  };
  const tar = Buffer.concat([entry("x-1.0/src/LICENSE", "deep"), entry("x-1.0/LICENSE", "top".repeat(400)), entry("x-1.0/NOTICE", "n"), Buffer.alloc(1024)]);
  assert.deepEqual(untar(tar), [{ name: "LICENSE", text: "top".repeat(400) }, { name: "NOTICE", text: "n" }]);
});

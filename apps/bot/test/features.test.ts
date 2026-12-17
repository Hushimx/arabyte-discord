import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pickWinners, shuffle } from "../../../packages/core/src/giveaways";
import { accountAgeTimeoutMs, describeActions, RaidModes, SlidingWindow } from "../src/lib/protection";
import { escapeHtml, renderTranscript } from "../src/lib/transcript";
import { ticketName } from "../src/lib/tickets";

describe("protection counters", () => {
  it("counts joins inside the window and forgets older ones", () => {
    const w = new SlidingWindow<string>();
    assert.deepEqual(w.add("g", "a", 0, 10_000), ["a"]);
    assert.deepEqual(w.add("g", "b", 5_000, 10_000), ["a", "b"]);
    // "a" is now 10s old, which is outside a 10s window
    assert.deepEqual(w.add("g", "c", 10_000, 10_000), ["b", "c"]);
    // other servers are counted separately
    assert.deepEqual(w.add("other", "x", 10_000, 10_000), ["x"]);
  });

  it("sweeps keys with nothing recent", () => {
    const w = new SlidingWindow<string>();
    w.add("old", "a", 0, 1000);
    w.add("new", "b", 5000, 1000);
    w.sweep(5500, 1000);
    assert.deepEqual(w.add("old", "c", 5500, 1000), ["c"]);
    assert.deepEqual(w.add("new", "d", 5500, 1000), ["b", "d"]);
  });

  it("keeps raid mode on until its end time, and lets it be extended or stopped", () => {
    const r = new RaidModes();
    assert.equal(r.active("g", 0), null);
    r.start("g", 1000);
    assert.equal(r.active("g", 999), 1000);
    r.start("g", 500); // a shorter start doesn't cut the current one short
    assert.equal(r.active("g", 999), 1000);
    assert.equal(r.active("g", 1000), null);
    r.start("g", 5000);
    assert.equal(r.stop("g"), true);
    assert.equal(r.active("g", 1), null);
  });

  it("describes what someone did", () => {
    assert.equal(describeActions(["ban", "ban", "channel delete"]), "2 bans, 1 channel delete");
  });

  it("times out a new account until it is old enough, within Discord's limits", () => {
    const day = 86_400_000;
    assert.equal(accountAgeTimeoutMs(0, 7, 2 * day), 5 * day);
    assert.equal(accountAgeTimeoutMs(0, 60, 0), 28 * day); // capped at 28 days
    assert.equal(accountAgeTimeoutMs(0, 1, day - 1000), 60_000); // at least a minute
  });
});

describe("giveaways", () => {
  it("shuffles without losing or repeating anyone", () => {
    const people = Array.from({ length: 50 }, (_, i) => `u${i}`);
    const out = shuffle(people);
    assert.equal(out.length, 50);
    assert.deepEqual([...out].sort(), [...people].sort());
  });

  it("picks distinct winners and skips people who can't win", async () => {
    const entries = ["a", "b", "c", "d", "e"];
    const winners = await pickWinners(entries, 3, (id) => id !== "c");
    assert.equal(winners.length, 3);
    assert.equal(new Set(winners).size, 3);
    assert.ok(!winners.includes("c"));
  });

  it("returns fewer winners when there aren't enough eligible entries", async () => {
    assert.deepEqual(await pickWinners(["a", "b"], 5, (id) => id === "b"), ["b"]);
    assert.deepEqual(await pickWinners([], 1, () => true), []);
  });

  it("gives everyone a fair chance", async () => {
    const wins = new Map<string, number>();
    for (let i = 0; i < 4000; i++) {
      const [w] = await pickWinners(["a", "b", "c", "d"], 1, () => true);
      wins.set(w!, (wins.get(w!) ?? 0) + 1);
    }
    for (const id of ["a", "b", "c", "d"]) {
      const n = wins.get(id) ?? 0;
      assert.ok(n > 800 && n < 1200, `${id} won ${n} of 4000`);
    }
  });
});

describe("tickets", () => {
  it("names ticket channels with padded numbers", () => {
    assert.equal(ticketName(7), "ticket-0007");
    assert.equal(ticketName(12345), "ticket-12345");
  });

  it("escapes message text in transcripts", () => {
    assert.equal(escapeHtml(`<script>"x" & 'y'</script>`), "&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;");
    const html = renderTranscript({
      serverName: "Arabyte",
      title: "Ticket #1",
      subtitle: "test",
      messages: [
        {
          authorName: "سارة",
          authorAvatar: "https://cdn.discordapp.com/embed/avatars/0.png",
          bot: false,
          at: new Date("2026-12-18T10:00:00Z"),
          content: "**hi** <img src=x onerror=alert(1)>\nline two",
          attachments: [{ name: "log.txt", url: "https://cdn.discordapp.com/x/log.txt" }],
          embeds: [],
        },
      ],
    });
    assert.ok(html.includes("<strong>hi</strong>"));
    assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
    assert.ok(!html.includes("<img src=x"));
    assert.ok(html.includes("line two"));
    assert.ok(html.includes("سارة"));
    assert.ok(html.includes("log.txt"));
  });
});

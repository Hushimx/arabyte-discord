import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { levelFromXp, messageXp, progressFor, totalXpForLevel, xpToNext } from "@arabyte/core/levels";
import { renderTemplate } from "@arabyte/core/templates";
import { resolveSettings } from "../../../packages/core/src/settings";
import { formatDuration, parseDuration } from "../src/lib/duration";
import { parseEmoji, parseMessageLink, reactionKey } from "../src/lib/emoji";
import { formatTime, isSoundCloudUrl, isUrl, parseTime } from "../src/lib/music";

describe("levels", () => {
  it("uses the 5n² + 50n + 100 curve", () => {
    assert.equal(xpToNext(0), 100);
    assert.equal(xpToNext(1), 155);
    assert.equal(totalXpForLevel(2), 255);
  });

  it("finds the level for an XP total, at and around each boundary", () => {
    assert.equal(levelFromXp(0), 0);
    assert.equal(levelFromXp(99), 0);
    assert.equal(levelFromXp(100), 1);
    assert.equal(levelFromXp(254), 1);
    assert.equal(levelFromXp(255), 2);
    for (let level = 0; level < 60; level++) {
      assert.equal(levelFromXp(totalXpForLevel(level)), level);
    }
  });

  it("reports progress inside the current level", () => {
    const p = progressFor(130);
    assert.deepEqual({ level: p.level, current: p.current, needed: p.needed }, { level: 1, current: 30, needed: 155 });
  });

  it("gives 15 to 25 XP per message", () => {
    assert.equal(messageXp(() => 0), 15);
    assert.equal(messageXp(() => 0.9999), 25);
  });
});

describe("templates", () => {
  it("fills the placeholders it knows and leaves the rest", () => {
    assert.equal(
      renderTemplate("Hi {user}, welcome to {server} (#{count}) {unknown}", { user: "<@1>", server: "Arabyte", count: 7 }),
      "Hi <@1>, welcome to Arabyte (#7) {unknown}",
    );
  });

  it("falls back to default messages and colors", () => {
    const s = resolveSettings("1", null);
    assert.ok(s.welcomeMessage.includes("{user}"));
    assert.equal(s.accentColor, "#2EE6A8");
    assert.equal(resolveSettings("1", { accentColor: "red" } as never).accentColor, "#2EE6A8");
  });
});

describe("durations", () => {
  it("parses common forms", () => {
    assert.equal(parseDuration("30s"), 30);
    assert.equal(parseDuration("10m"), 600);
    assert.equal(parseDuration("1d12h"), 129_600);
    assert.equal(parseDuration("1 h"), 3600);
    assert.equal(parseDuration("ten minutes"), null);
    assert.equal(parseDuration("0m"), null);
  });

  it("formats seconds", () => {
    assert.equal(formatDuration(90), "1m 30s");
    assert.equal(formatDuration(86_400 * 2 + 3600), "2d 1h");
  });
});

describe("emoji and links", () => {
  it("parses unicode and custom emojis", () => {
    assert.deepEqual(parseEmoji("🔥"), { key: "🔥", react: "🔥" });
    assert.deepEqual(parseEmoji("<:arabyte:123456789012345678>"), { key: "123456789012345678", react: "123456789012345678" });
    assert.deepEqual(parseEmoji("<a:spin:123456789012345678>")?.key, "123456789012345678");
    assert.equal(parseEmoji("hello"), null);
  });

  it("matches reactions to stored keys", () => {
    assert.equal(reactionKey({ id: null, name: "🔥" }), "🔥");
    assert.equal(reactionKey({ id: "123456789012345678", name: "arabyte" }), "123456789012345678");
  });

  it("parses message links", () => {
    assert.deepEqual(parseMessageLink("https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333"), {
      guildId: "111111111111111111",
      channelId: "222222222222222222",
      messageId: "333333333333333333",
    });
    assert.equal(parseMessageLink("https://example.com"), null);
  });
});

describe("music", () => {
  it("formats track times", () => {
    assert.equal(formatTime(0), "0:00");
    assert.equal(formatTime(187_000), "3:07");
    assert.equal(formatTime(3_729_000), "1:02:09");
    assert.equal(formatTime(5_000, true), "LIVE");
    assert.equal(formatTime(undefined), "0:00");
  });

  it("reads seek times", () => {
    assert.equal(parseTime("90"), 90_000);
    assert.equal(parseTime("1:30"), 90_000);
    assert.equal(parseTime("1:02:30"), 3_750_000);
    assert.equal(parseTime("1:2:3:4"), null);
    assert.equal(parseTime("abc"), null);
    assert.equal(parseTime("-5"), null);
  });

  it("tells links from search words", () => {
    assert.ok(isUrl("https://open.spotify.com/track/0eG08cBeKk0mzykKjw4hcQ"));
    assert.ok(isUrl("https://soundcloud.com/artist/song"));
    assert.ok(isUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"));
    assert.ok(!isUrl("fairuz kifak inta"));
    assert.ok(!isUrl("https://example.com with spaces"));
  });

  it("spots SoundCloud links", () => {
    assert.ok(isSoundCloudUrl("https://soundcloud.com/artist/song"));
    assert.ok(isSoundCloudUrl("https://on.soundcloud.com/AbC123"));
    assert.ok(isSoundCloudUrl("https://m.soundcloud.com/artist/sets/mix"));
    assert.ok(!isSoundCloudUrl("https://soundcloud.community/x"));
    assert.ok(!isSoundCloudUrl("https://www.youtube.com/watch?v=x"));
  });
});

import { describe, expect, it } from "vitest";
import { drunkLabel, Tavern, TIP_DRINK_DECLINE, TIP_DRINK_LABEL, type Guest, type Target } from "../src/game/tavern";

/** The real room: two tables of two, a round table of three, and four bar stools. */
const TABLES = ["A", "A", "B", "B", "C", "C", "C", "Bar", "Bar", "Bar", "Bar"];
const idle = { listeningTo: null, night: true };

function run(t: Tavern, seconds: number): void {
  for (let i = 0; i < seconds * 10; i++) t.tick(0.1, idle);
}

/** Night `night` (0-based), open, with everyone due by `seconds` seated. */
function atNight(night: number, seconds: number): Tavern {
  const t = new Tavern(TABLES.length, TABLES);
  t.nightIndex = night;
  t.open();
  t.tick(0, idle);
  run(t, seconds);
  for (const guest of t.guests) t.guestArrived(guest.id);
  return t;
}

const partyOf = (t: Tavern, party: number): Guest[] => t.guests.filter((g) => g.party === party);
const at = (guest: Guest): Target => ({ kind: "guest", id: guest.id });

describe("parties", () => {
  it("seat a party together at one table", () => {
    const t = atNight(1, 24);
    const party = partyOf(t, 0);
    expect(party).toHaveLength(2);
    expect(new Set(party.map((g) => TABLES[g.seat])).size).toBe(1);
    expect(TABLES[party[0].seat]).not.toBe("Bar");
  });

  it("seat a party side by side at the bar when no table fits them", () => {
    const t = atNight(2, 16);
    const party = partyOf(t, 0);
    expect(party).toHaveLength(3);
    expect(new Set(party.map((g) => TABLES[g.seat])).size).toBe(1);
  });

  it("stay at the table until the last of them has finished eating", () => {
    const t = atNight(0, 18);
    const [first, second] = partyOf(t, 0);
    first.status = "eating";
    first.eatLeft = 0.5;
    second.status = "eating";
    second.eatLeft = 3;
    run(t, 1);
    expect(first.status).toBe("eating");
    run(t, 3);
    expect(first.status).toBe("leaving");
    expect(second.status).toBe("leaving");
  });

  it("let the others go once a guest at the table has walked out", () => {
    const t = atNight(0, 18);
    const [first, second] = partyOf(t, 0);
    first.status = "eating";
    first.eatLeft = 0.5;
    second.patience = 1;
    run(t, 2);
    expect(second.status).toBe("leaving");
    expect(first.status).toBe("leaving");
  });

  it("invite you over only once two are seated, and only with empty hands", () => {
    const t = new Tavern(TABLES.length, TABLES);
    t.open();
    t.tick(0, idle);
    run(t, 18);
    const [first, second] = partyOf(t, 0);
    t.guestArrived(first.id);
    expect(t.prompt(0, at(first))).toBeNull();
    t.guestArrived(second.id);
    expect(t.prompt(0, at(first))).toEqual({ label: "Join their conversation", actionable: true });
    t.interact(0, { kind: "station", station: "bread" });
    // Holding bread: serving the farmer who wants it comes first, and the other won't chat.
    expect(t.prompt(0, at(first))?.label).toBe("Serve bread");
    expect(t.prompt(0, at(second))).toBeNull();
  });

  it("let you drink with them: trust, gossip, and a drunker innkeeper", () => {
    const t = atNight(0, 18);
    const trust = t.trust;
    t.interact(0, at(partyOf(t, 0)[0]));
    expect(t.talkingTo).toBe(0);
    expect(t.talkLines.length).toBeGreaterThan(0);
    t.chooseTalk(0);
    // Ale (no bottles on this table): KP's pale ale, a tenth of the way to the top.
    expect(t.drunk).toBeCloseTo(0.1);
    expect(t.trust).toBe(trust + 1);
    expect(t.talkLines.map((line) => line.text)).toContain(t.plan.parties[0].gossip);
    t.chooseTalk(0);
    expect(t.drunk).toBeCloseTo(0.2);
    expect(t.trust).toBe(trust + 1);
    t.chooseTalk(0);
    t.chooseTalk(0);
    expect(t.drunk).toBeCloseTo(0.4);
    // A mug's worth a table (four drinks, KP's ale), then they stop pouring.
    expect(t.talkChoices[0].disabled).toBe(true);
    t.chooseTalk(t.talkChoices.length - 1);
    expect(t.talkingTo).toBeNull();
  });

  it("let the rumor slip once you drink with the table that has it", () => {
    const t = atNight(1, 24);
    t.interact(0, at(partyOf(t, 0)[0]));
    expect(t.heardRumor).toBe(false);
    t.chooseTalk(0);
    expect(t.heardRumor).toBe(true);
  });

  it("cool the heat when you drink with soldiers", () => {
    const t = atNight(1, 30);
    t.heat = 3;
    t.interact(0, at(partyOf(t, 1)[0]));
    t.chooseTalk(0);
    expect(t.heat).toBe(2);
  });

  it("buy a jug: gold and patience back, and the tap never runs dry", () => {
    const t = atNight(0, 18);
    const party = partyOf(t, 0);
    party[0].patience = 1;
    const gold = t.gold;
    const tap = t.tapLeft;
    t.interact(0, at(party[0]));
    t.chooseTalk(1);
    expect(t.gold).toBe(gold + 6);
    expect(t.tapLeft).toBe(tap);
    expect(party[0].patience).toBe(party[0].maxPatience);
    expect(t.talkChoices[1].disabled).toBe(true);
  });
});

describe("drinking", () => {
  it("wears off with time, and sleep clears it", () => {
    const t = atNight(0, 18);
    t.interact(0, at(partyOf(t, 0)[0]));
    t.chooseTalk(0);
    t.chooseTalk(t.talkChoices.length - 1);
    t.drunk = 0.35;
    run(t, 10);
    expect(t.drunk).toBeCloseTo(0.335);
    expect(drunkLabel(t.drunk)).toBe("Tipsy");
    t.drunk = 0.9;
    t.phase = "bedtime";
    t.sleep();
    expect(t.drunk).toBe(0);
  });

  it("warns you once you've had too much, but it's yours to drink, and it goes over the limit", () => {
    const t = atNight(0, 18);
    t.drunk = 0.96;
    t.interact(0, at(partyOf(t, 0)[0]));
    expect(t.talkChoices[0].label).toContain("more than enough");
    expect(t.talkChoices[0].disabled).toBe(false);
    t.chooseTalk(0);
    expect(t.drunk).toBe(1);
    expect(t.overLimit).toBeGreaterThan(0);
  });

  it("makes you drop what you carry when you stumble, except a cask", () => {
    const t = atNight(0, 0);
    t.interact(0, { kind: "station", station: "bread" });
    t.stumble(0);
    expect(t.carrying[0]).toBeNull();
    t.interact(0, { kind: "station", station: "barrel" });
    t.stumble(0);
    expect(t.carrying[0]).toBe("cask");
  });

  it("slows the tap", () => {
    const t = atNight(0, 0);
    const tap: Target = { kind: "station", station: "tap" };
    // The pour is held at the tap (holdwork.ts): drunk, it takes longer to fill.
    const sober = t.prompt(0, tap)!.hold!.seconds;
    t.drunk = 1;
    const drunk = t.prompt(0, tap)!.hold!.seconds;
    expect(sober).toBeLessThanOrEqual(1.5);
    expect(drunk).toBeGreaterThan(1.6);
    expect(drunk).toBeLessThanOrEqual(2.4);
  });
});

describe("a drink as a tip", () => {
  /** A seated farmer served well, with chance fixed so they always offer a drink. */
  function tipped(setup: (t: Tavern) => void = () => {}, roll = 0): Tavern {
    const t = new Tavern(TABLES.length, TABLES);
    t.random = () => roll;
    setup(t);
    t.open();
    t.tick(0, idle);
    run(t, 4);
    const guest = t.guests[0];
    t.guestArrived(guest.id);
    t.interact(0, { kind: "station", station: "tap" });
    run(t, 2);
    t.interact(0, at(guest));
    return t;
  }

  const said = (t: Tavern) => t.talkLines.map((line) => line.text);
  /** Turns down the drink they offered, which brings on what they say next: a compliment, a favor or a dare. */
  const pastDrink = (t: Tavern) => t.chooseTalk(t.talkChoices.findIndex((c) => c.label.startsWith(TIP_DRINK_DECLINE)));

  it("opens a conversation with the guest, who offers you a drink", () => {
    const t = tipped();
    expect(t.inConversation).toBe(true);
    expect(t.talkLines[0].speaker).toMatch(/^Farmer/);
    // First only the drink they offered is asked, right under their offer: taken or turned down, both with willpower
    // (KP), and walking off isn't there until she's answered it.
    expect(t.talkChoices.map((c) => c.label)).toEqual([`${TIP_DRINK_LABEL} (ale) · 3 will`, `${TIP_DRINK_DECLINE} · 5 will`]);
    const gold = t.gold;
    t.chooseTalk(0);
    expect(t.drunk).toBeCloseTo(0.1);
    expect(t.gold).toBe(gold + 2);
    expect(t.persona.drinks).toBe(1);
    expect(t.talkReplyLines[0]).toEqual({ speaker: "You", text: "\"Cheers!\"" });
    // Then what they say next, with its own answers, and no drink among them.
    expect(t.talkReplyLines.at(-1)?.speaker).toMatch(/^Farmer/);
    expect(t.talkChoices.some((c) => c.label.startsWith(TIP_DRINK_LABEL))).toBe(false);
    t.chooseTalk(t.talkChoices.length - 1);
    expect(t.inConversation).toBe(false);
  });

  it("flatters a shy innkeeper gently, and a known flirt boldly", () => {
    const shy = tipped((t) => (t.playerBody = "Female"));
    const bold = tipped((t) => {
      t.playerBody = "Female";
      t.persona.flirt = 8;
    });
    pastDrink(shy);
    pastDrink(bold);
    expect(said(shy)).toContain("\"Has anyone told you you've got the prettiest eyes on the whole pass?\"");
    expect(said(bold).some((text) => text.includes("flirt back"))).toBe(true);
    // Only a known flirt gets to flirt back shamelessly.
    expect(shy.talkChoices.map((c) => c.label)).not.toContain("Flirt back shamelessly");
    expect(bold.talkChoices.map((c) => c.label)).toContain("Flirt back shamelessly");
  });

  it("fits the compliment to who you play", () => {
    const him = tipped((t) => (t.playerBody = "Male"));
    pastDrink(him);
    expect(said(him)).toContain("\"Look at the arms on you! Bet you roll those casks like they're apples.\"");
  });

  it("builds your reputation from how you answer", () => {
    const t = tipped();
    pastDrink(t);
    const play = t.talkChoices.findIndex((c) => c.label === "Laugh and play along");
    t.chooseTalk(play);
    expect(t.persona.flirt).toBe(1);
    expect(t.gold).toBeGreaterThan(0);
  });

  it("brings up what you did at last call", () => {
    const t = tipped((t) => (t.persona.protected = 1));
    expect(said(t).some((text) => text.includes("sent the baron's man the wrong way"))).toBe(true);
  });

  it("asks a favor instead, sometimes, and the favor depends on who's asking and what they've heard", () => {
    // The first rolls decide how the guest feels walking in and open the conversation; rolls of 0.7 after
    // those skip the compliment, so the farmer asks a favor.
    const favorRolls = (t: Tavern) => {
      let rolls = 0;
      t.random = () => (rolls++ < 4 ? 0 : 0.7);
    };
    const asked = tipped(favorRolls);
    pastDrink(asked);
    expect(said(asked).some((text) => /letter|ewe|slate/.test(text))).toBe(true);
    const distrusted = tipped((t) => {
      favorRolls(t);
      t.persona.sold = 1;
    });
    pastDrink(distrusted);
    expect(said(distrusted).some((text) => text.includes("I hear you sell what you hear"))).toBe(true);
  });

  it("says your answer aloud before what comes of it", () => {
    const t = tipped();
    pastDrink(t);
    t.chooseTalk(t.talkChoices.findIndex((c) => c.label === "Laugh and play along"));
    expect(t.talkReplyLines[0].speaker).toBe("You");
    expect(t.talkReplyLines[1].speaker).toBeNull();
  });

  it("never asks the same favor twice", () => {
    const t = tipped((t) => {
      let rolls = 0;
      t.random = () => (rolls++ < 4 ? 0 : 0.7);
    });
    const asks = new Set<string>();
    const favorText = () => said(t).find((text) => /letter|ewe|slate/.test(text));
    for (let i = 0; i < 4; i++) {
      if (t.inConversation) pastDrink(t);
      const ask = favorText();
      if (ask) {
        expect(asks.has(ask)).toBe(false);
        asks.add(ask);
      }
      t.chooseTalk(t.talkChoices.length - 1);
      t.interact(0, { kind: "station", station: "tap" });
      run(t, 2);
      const guest = t.guests[0];
      guest.status = "waiting";
      // The first roll lets them tip you a drink; the rest pass over the compliment for a favor.
      let rolls = 0;
      t.random = () => (rolls++ === 0 ? 0 : 0.7);
      t.interact(0, at(guest));
    }
    expect(asks.size).toBeGreaterThanOrEqual(2);
  });

  it("doesn't repeat itself while it has something new to say", () => {
    const t = tipped((t) => (t.playerBody = "Female"));
    const first = said(t)[1];
    t.chooseTalk(t.talkChoices.length - 1);
    t.interact(0, { kind: "station", station: "tap" });
    run(t, 2);
    const guest = t.guests[0];
    guest.status = "waiting";
    t.interact(0, at(guest));
    expect(said(t)[1]).not.toBe(first);
  });
});

describe("reputation", () => {
  it("remembers what you did at last call, and keeps it in the save", () => {
    const t = new Tavern(TABLES.length, TABLES);
    t.open();
    t.tick(0, idle);
    t.heardRumor = true;
    t.phase = "lastcall";
    t.chooseLastCall(2);
    expect(t.persona.sold).toBe(1);
    expect(t.persona.greed).toBe(2);
    const loaded = new Tavern(TABLES.length, TABLES);
    loaded.restore(t.snapshot());
    expect(loaded.persona).toEqual(t.persona);
  });

  it("starts from nothing when an old save has none", () => {
    const t = new Tavern(TABLES.length, TABLES);
    const save = t.snapshot();
    delete save.persona;
    t.persona.flirt = 5;
    t.restore(save);
    expect(t.persona.flirt).toBe(0);
  });
});

describe("guests going for your clothes", () => {
  /** Sitting with the first party on the first night, playing `body`, with every roll as high as it goes. */
  function sat(body: "Male" | "Female"): Tavern {
    const t = atNight(0, 18);
    t.playerBody = body;
    t.interact(0, at(partyOf(t, 0)[0]));
    t.random = () => 0.99;
    return t;
  }

  it("can happen once you drink with a table, and you choose whether to let them", () => {
    const t = sat("Female");
    t.chooseTalk(0);
    const labels = t.talkChoices.map((c) => c.label);
    expect(labels).toContain("Let them untie your apron");
    expect(labels).toContain("Slap their hand away");
    expect(labels[labels.length - 1]).toBe("Get back to work");
  });

  it("takes the piece off you for gold, and says your answer", () => {
    const t = sat("Female");
    t.chooseTalk(0);
    const gold = t.gold;
    t.chooseTalk(t.talkChoices.findIndex((c) => c.label === "Let them untie your apron"));
    expect(t.stripped).toBe(1);
    expect(t.strippedPieces).toEqual(["apron"]);
    expect(t.gold).toBe(gold + 3);
    expect(t.talkReplyLines[0].speaker).toBe("You");
    // Answered: the dare is gone from the choices.
    expect(t.talkChoices.map((c) => c.label)).not.toContain("Slap their hand away");
  });

  it("leaves you dressed, and more respected, when you slap their hand away", () => {
    const t = sat("Female");
    t.chooseTalk(0);
    const respect = t.persona.respect;
    t.chooseTalk(t.talkChoices.findIndex((c) => c.label === "Slap their hand away"));
    expect(t.stripped).toBe(0);
    expect(t.persona.respect).toBe(respect + 1);
  });

  it("ends with the smallclothes, then has nothing left to dare", () => {
    const t = sat("Male");
    t.stripped = 2;
    expect(t.nextStripPiece?.id).toBe("smalls");
    t.stripped = 3;
    expect(t.nextStripPiece).toBeNull();
    t.chooseTalk(0);
    expect(t.talkChoices).toHaveLength(3);
  });

  it("is all back on by morning", () => {
    const t = sat("Male");
    t.stripped = 1;
    t.phase = "lastcall";
    t.chooseLastCall(0);
    t.sleep();
    t.nextNight();
    expect(t.stripped).toBe(0);
    expect(t.strippedPieces).toEqual([]);
  });
});

describe("guests going for your clothes, Consent off (Karryn's Prison)", () => {
  function satOff(bodyDesire: number): Tavern {
    const t = atNight(0, 18);
    t.playerBody = "Female";
    t.touchSettings = { ...t.touchSettings, autoTouch: true, agreed: true };
    t.meters.body = bodyDesire;
    t.interact(0, at(partyOf(t, 0)[0]));
    t.random = () => 0.99;
    return t;
  }

  it("lets the piece go, unasked, when she's warm enough for it", () => {
    const t = satOff(100);
    t.chooseTalk(0);
    expect(t.stripped).toBe(1);
    expect(t.talkChoices.map((c) => c.label)).not.toContain("Slap their hand away");
  });

  it("slaps the hand away, unasked, when she isn't", () => {
    const t = satOff(0);
    t.chooseTalk(0);
    expect(t.stripped).toBe(0);
    expect(t.talkChoices.map((c) => c.label)).not.toContain("Slap their hand away");
  });
});

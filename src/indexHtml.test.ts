import { describe, expect, it } from "vitest";
import indexHtml from "../index.html?raw";

// index.html's head is run the way a browser runs it while it reads the page. Node has no
// browser, so a stand-in page takes the head's elements in order: a base element joins the head,
// a script with no src runs, and a script with a src (env.js) is asked for at its address
// resolved against the page's base at that moment, which is the first base in the head with an
// href, or else the page's own address. env.js answers only inside the app, as ProxyApi and
// nginx do, and then sets its settings as the container's env.js does.

const SETTINGS = { environment: "staging", oidcIssuer: "https://login.example.test/", basePath: "" };

/** One element of the stand-in head: its tag and its attributes. */
class StandInElement {
  private readonly attributes = new Map<string, string>();

  constructor(
    readonly tagName: string,
    private readonly head: StandInElement[],
  ) {}

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  remove(): void {
    this.head.splice(this.head.indexOf(this), 1);
  }
}

interface StandInWindow {
  location: URL;
  __PELLEREX_ENV__?: typeof SETTINGS;
  __PELLEREX_BASE_PATH__?: string;
}

/** Reads index.html's head at the page address, with the app served at the app address. */
function openPage(pageAddress: string, appAddress: string, settings = SETTINGS) {
  const head: StandInElement[] = [];
  const window: StandInWindow = { location: new URL(pageAddress) };
  const document = {
    head: { appendChild: (element: StandInElement) => head.push(element) },
    createElement: (tagName: string) => new StandInElement(tagName, head),
    getElementById: (id: string) => head.find((element) => element.getAttribute("id") === id) ?? null,
  };
  const pageBase = () => {
    const base = head.find((element) => element.tagName === "base" && element.getAttribute("href") !== null);
    return new URL(base?.getAttribute("href") ?? pageAddress, pageAddress);
  };
  let envJsAddress = "";

  // The head without its comments, whose words name elements too
  const headMarkup = (/<head>([\s\S]*)<\/head>/.exec(indexHtml)?.[1] ?? "").replace(/<!--[\s\S]*?-->/g, "");
  for (const [, baseAttributes, scriptAttributes, scriptCode] of headMarkup.matchAll(
    /<base\b([^>]*?)\/?>|<script\b([^>]*)>([\s\S]*?)<\/script>/g,
  )) {
    const attributes = new Map(
      [...(baseAttributes ?? scriptAttributes).matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]),
    );
    if (baseAttributes !== undefined) {
      const base = new StandInElement("base", head);
      attributes.forEach((value, name) => base.setAttribute(name, value));
      head.push(base);
    } else if (attributes.has("src")) {
      envJsAddress = new URL(attributes.get("src")!, pageBase()).href;
      if (envJsAddress.startsWith(appAddress)) window.__PELLEREX_ENV__ = settings;
    } else {
      new Function("window", "document", scriptCode)(window, document);
    }
  }

  return {
    envJsAddress,
    settings: window.__PELLEREX_ENV__,
    bases: head.filter((element) => element.tagName === "base").length,
    base: document.getElementById("pellerex-base")?.getAttribute("href"),
    routerBase: window.__PELLEREX_BASE_PATH__,
    address: window.location.href,
  };
}

// Each address the page can be opened at, with where it must ask for env.js and the router base
// it must settle on
const OPENINGS = [
  {
    opened: "under the prefix with its closing slash",
    page: "https://app.example.test/proxy/shop/staging/",
    app: "https://app.example.test/proxy/shop/staging/",
    envJs: "https://app.example.test/proxy/shop/staging/env.js",
    routerBase: "/proxy/shop/staging",
  },
  {
    opened: "under the prefix without its closing slash, where Log out leads",
    page: "https://app.example.test/proxy/shop/staging",
    app: "https://app.example.test/proxy/shop/staging/",
    envJs: "https://app.example.test/proxy/shop/staging/env.js",
    routerBase: "/proxy/shop/staging",
  },
  {
    opened: "without its closing slash and with a query string, as a link in an email has",
    page: "https://app.example.test/proxy/shop/staging?ref=email",
    app: "https://app.example.test/proxy/shop/staging/",
    envJs: "https://app.example.test/proxy/shop/staging/env.js",
    routerBase: "/proxy/shop/staging",
  },
  {
    opened: "in the quality assurance environment without the closing slash",
    page: "https://app.example.test/proxy/shop/qualityassurance",
    app: "https://app.example.test/proxy/shop/qualityassurance/",
    envJs: "https://app.example.test/proxy/shop/qualityassurance/env.js",
    routerBase: "/proxy/shop/qualityassurance",
  },
  {
    opened: "at a deep link under the prefix",
    page: "https://app.example.test/proxy/shop/staging/dashboard",
    app: "https://app.example.test/proxy/shop/staging/",
    envJs: "https://app.example.test/proxy/shop/staging/env.js",
    routerBase: "/proxy/shop/staging",
  },
  {
    opened: "at a deeper link under the prefix",
    page: "https://app.example.test/proxy/shop/staging/orders/42/items",
    app: "https://app.example.test/proxy/shop/staging/",
    envJs: "https://app.example.test/proxy/shop/staging/orders/42/env.js",
    routerBase: "/proxy/shop/staging",
  },
  {
    opened: "through ProxyApi on a developer's machine with the closing slash",
    page: "https://localhost:11201/shop/production/",
    app: "https://localhost:11201/shop/production/",
    envJs: "https://localhost:11201/shop/production/env.js",
    routerBase: "/shop/production",
  },
  {
    opened: "through ProxyApi on a developer's machine without the closing slash",
    page: "https://localhost:11201/shop/production",
    app: "https://localhost:11201/shop/production/",
    envJs: "https://localhost:11201/shop/production/env.js",
    routerBase: "/shop/production",
  },
  {
    opened: "at the root of a custom domain",
    page: "https://shop.example.test/",
    app: "https://shop.example.test/",
    envJs: "https://shop.example.test/env.js",
    routerBase: "",
  },
  {
    opened: "at a deep link on a custom domain",
    page: "https://shop.example.test/orders/42",
    app: "https://shop.example.test/",
    envJs: "https://shop.example.test/orders/env.js",
    routerBase: "",
  },
];

describe("the page's start, in index.html", () => {
  // A plain loop rather than it.each, whose names would cut each address's words short
  for (const { opened, page, app, envJs, routerBase } of OPENINGS) {
    it(`loads its settings from inside the app and keeps its address when opened ${opened}`, () => {
      const result = openPage(page, app);

      expect(result.envJsAddress).toBe(envJs);
      expect(result.settings).toEqual(SETTINGS);
      expect(result.routerBase).toBe(routerBase);
      expect(result.base).toBe(`${routerBase}/`);
      expect(result.bases).toBe(1);
      expect(result.address).toBe(page);
    });
  }

  it("takes the base path env.js names over the one the address gives", () => {
    const opened = openPage("https://shop.example.test/", "https://shop.example.test/", {
      ...SETTINGS,
      basePath: "/proxy/shop/production",
    });

    expect(opened.base).toBe("/proxy/shop/production/");
    expect(opened.routerBase).toBe("/proxy/shop/production");
  });
});

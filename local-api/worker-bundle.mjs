// workers/api/node_modules/hono/dist/compose.js
var compose = (middleware, onError, onNotFound) => {
  return (context, next) => {
    let index = -1;
    return dispatch(0);
    async function dispatch(i) {
      if (i <= index) {
        throw new Error("next() called multiple times");
      }
      index = i;
      let res;
      let isError = false;
      let handler;
      if (middleware[i]) {
        handler = middleware[i][0][0];
        context.req.routeIndex = i;
      } else {
        handler = i === middleware.length && next || void 0;
      }
      if (handler) {
        try {
          res = await handler(context, () => dispatch(i + 1));
        } catch (err) {
          if (err instanceof Error && onError) {
            context.error = err;
            res = await onError(err, context);
            isError = true;
          } else {
            throw err;
          }
        }
      } else {
        if (context.finalized === false && onNotFound) {
          res = await onNotFound(context);
        }
      }
      if (res && (context.finalized === false || isError)) {
        context.res = res;
      }
      return context;
    }
  };
};

// workers/api/node_modules/hono/dist/request/constants.js
var GET_MATCH_RESULT = /* @__PURE__ */ Symbol();

// workers/api/node_modules/hono/dist/utils/buffer.js
var bufferToFormData = (arrayBuffer, contentType) => {
  const response = new Response(arrayBuffer, {
    headers: {
      // Normalize the media type (case-insensitive) while keeping parameters like the boundary
      "Content-Type": contentType.replace(/^[^;]+/, (mediaType) => mediaType.toLowerCase())
    }
  });
  return response.formData();
};

// workers/api/node_modules/hono/dist/utils/body.js
var MAX_NESTING_DEPTH = 32;
var MAX_NESTED_OBJECTS = 1e4;
var isRawRequest = (request) => "headers" in request;
var parseBody = async (request, options = /* @__PURE__ */ Object.create(null)) => {
  const { all = false, dot = false } = options;
  const headers = isRawRequest(request) ? request.headers : request.raw.headers;
  const contentType = headers.get("Content-Type");
  const mediaType = contentType?.split(";")[0].trim().toLowerCase();
  if (mediaType === "multipart/form-data" || mediaType === "application/x-www-form-urlencoded") {
    return parseFormData(request, { all, dot });
  }
  return {};
};
async function parseFormData(request, options) {
  if (!isRawRequest(request) && request.bodyCache.formData) {
    return convertFormDataToBodyData(
      await request.bodyCache.formData,
      options
    );
  }
  const headers = isRawRequest(request) ? request.headers : request.raw.headers;
  const arrayBuffer = await request.arrayBuffer();
  const formDataPromise = bufferToFormData(arrayBuffer, headers.get("Content-Type") || "");
  if (!isRawRequest(request)) {
    request.bodyCache.formData = formDataPromise;
  }
  const formData = await formDataPromise;
  if (formData) {
    return convertFormDataToBodyData(formData, options);
  }
  return {};
}
function convertFormDataToBodyData(formData, options) {
  const form = /* @__PURE__ */ Object.create(null);
  const nestingState = { count: 0 };
  formData.forEach((value, key) => {
    const shouldParseAllValues = options.all || key.endsWith("[]");
    if (!shouldParseAllValues) {
      form[key] = value;
    } else {
      handleParsingAllValues(form, key, value);
    }
  });
  if (options.dot) {
    Object.entries(form).forEach(([key, value]) => {
      const shouldParseDotValues = key.includes(".");
      if (shouldParseDotValues) {
        handleParsingNestedValues(form, key, value, nestingState);
        delete form[key];
      }
    });
  }
  return form;
}
var handleParsingAllValues = (form, key, value) => {
  if (form[key] !== void 0) {
    if (Array.isArray(form[key])) {
      ;
      form[key].push(value);
    } else {
      form[key] = [form[key], value];
    }
  } else {
    if (!key.endsWith("[]")) {
      form[key] = value;
    } else {
      form[key] = [value];
    }
  }
};
var handleParsingNestedValues = (form, key, value, state) => {
  if (/(?:^|\.)__proto__\./.test(key)) {
    return;
  }
  let nestedForm = form;
  const keys = key.split(".", MAX_NESTING_DEPTH + 2);
  if (keys.length > MAX_NESTING_DEPTH + 1) {
    throwNestingLimitExceeded();
  }
  keys.forEach((key2, index) => {
    if (index === keys.length - 1) {
      nestedForm[key2] = value;
    } else {
      if (!nestedForm[key2] || typeof nestedForm[key2] !== "object" || Array.isArray(nestedForm[key2]) || nestedForm[key2] instanceof File) {
        if (state.count++ >= MAX_NESTED_OBJECTS) {
          throwNestingLimitExceeded();
        }
        nestedForm[key2] = /* @__PURE__ */ Object.create(null);
      }
      nestedForm = nestedForm[key2];
    }
  });
};
var throwNestingLimitExceeded = () => {
  throw new Error("Nesting limit exceeded");
};

// workers/api/node_modules/hono/dist/utils/url.js
var splitPath = (path) => {
  const paths = path.split("/");
  if (paths[0] === "") {
    paths.shift();
  }
  return paths;
};
var splitRoutingPath = (routePath) => {
  const { groups, path } = extractGroupsFromPath(routePath);
  const paths = splitPath(path);
  return replaceGroupMarks(paths, groups);
};
var extractGroupsFromPath = (path) => {
  const groups = [];
  path = path.replace(/\{[^}]+\}/g, (match2, index) => {
    const mark = `@${index}`;
    groups.push([mark, match2]);
    return mark;
  });
  return { groups, path };
};
var replaceGroupMarks = (paths, groups) => {
  for (let i = groups.length - 1; i >= 0; i--) {
    const [mark] = groups[i];
    for (let j = paths.length - 1; j >= 0; j--) {
      if (paths[j].includes(mark)) {
        paths[j] = paths[j].replace(mark, groups[i][1]);
        break;
      }
    }
  }
  return paths;
};
var patternCache = {};
var getPattern = (label2, next) => {
  if (label2 === "*") {
    return "*";
  }
  const match2 = label2.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
  if (match2) {
    const cacheKey = `${label2}#${next}`;
    if (!patternCache[cacheKey]) {
      if (match2[2]) {
        patternCache[cacheKey] = next && next[0] !== ":" && next[0] !== "*" ? [cacheKey, match2[1], new RegExp(`^${match2[2]}(?=/${next})`)] : [label2, match2[1], new RegExp(`^${match2[2]}$`)];
      } else {
        patternCache[cacheKey] = [label2, match2[1], true];
      }
    }
    return patternCache[cacheKey];
  }
  return null;
};
var tryDecode = (str, decoder2) => {
  try {
    return decoder2(str);
  } catch {
    return str.replace(/(?:%[0-9A-Fa-f]{2})+/g, (match2) => {
      try {
        return decoder2(match2);
      } catch {
        return match2;
      }
    });
  }
};
var tryDecodeURI = (str) => tryDecode(str, decodeURI);
var getPath = (request) => {
  const url = request.url;
  const start = url.indexOf("/", url.indexOf(":") + 4);
  let i = start;
  for (; i < url.length; i++) {
    const charCode = url.charCodeAt(i);
    if (charCode === 37) {
      const queryIndex = url.indexOf("?", i);
      const hashIndex = url.indexOf("#", i);
      const end = queryIndex === -1 ? hashIndex === -1 ? void 0 : hashIndex : hashIndex === -1 ? queryIndex : Math.min(queryIndex, hashIndex);
      const path = url.slice(start, end);
      return tryDecodeURI(path.includes("%25") ? path.replace(/%25/g, "%2525") : path);
    } else if (charCode === 63 || charCode === 35) {
      break;
    }
  }
  return url.slice(start, i);
};
var getPathNoStrict = (request) => {
  const result = getPath(request);
  return result.length > 1 && result.at(-1) === "/" ? result.slice(0, -1) : result;
};
var mergePath = (base, sub, ...rest) => {
  if (rest.length) {
    sub = mergePath(sub, ...rest);
  }
  return `${base?.[0] === "/" ? "" : "/"}${base}${sub === "/" ? "" : `${base?.at(-1) === "/" ? "" : "/"}${sub?.[0] === "/" ? sub.slice(1) : sub}`}`;
};
var checkOptionalParameter = (path) => {
  if (path.charCodeAt(path.length - 1) !== 63 || !path.includes(":")) {
    return null;
  }
  const segments = path.split("/");
  const results = [];
  let basePath = "";
  segments.forEach((segment) => {
    if (segment !== "" && !/\:/.test(segment)) {
      basePath += "/" + segment;
    } else if (/\:/.test(segment)) {
      if (segment.charCodeAt(segment.length - 1) === 63) {
        if (results.length === 0 && basePath === "") {
          results.push("/");
        } else {
          results.push(basePath);
        }
        const optionalSegment = segment.slice(0, -1);
        basePath += "/" + optionalSegment;
        results.push(basePath);
      } else {
        basePath += "/" + segment;
      }
    }
  });
  return results.filter((v, i, a) => a.indexOf(v) === i);
};
var tryDecodeURIComponent = (str) => str.indexOf("%") !== -1 ? tryDecode(str, decodeURIComponent_) : str;
var _decodeURI = (value) => {
  if (value.indexOf("+") !== -1) {
    value = value.replace(/\+/g, " ");
  }
  return tryDecodeURIComponent(value);
};
var _getQueryParam = (url, key, multiple) => {
  const hashIndex = url.indexOf("#", 8);
  if (hashIndex !== -1) {
    url = url.slice(0, hashIndex);
  }
  let encoded;
  if (!multiple && key && key.indexOf("%") === -1 && key.indexOf("+") === -1) {
    let keyIndex2 = url.indexOf("?", 8);
    if (keyIndex2 === -1) {
      return void 0;
    }
    if (!url.startsWith(key, keyIndex2 + 1)) {
      keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    }
    while (keyIndex2 !== -1) {
      const trailingKeyCode = url.charCodeAt(keyIndex2 + key.length + 1);
      if (trailingKeyCode === 61) {
        const valueIndex = keyIndex2 + key.length + 2;
        const endIndex = url.indexOf("&", valueIndex);
        return _decodeURI(url.slice(valueIndex, endIndex === -1 ? void 0 : endIndex));
      } else if (trailingKeyCode == 38 || isNaN(trailingKeyCode)) {
        return "";
      }
      keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    }
    encoded = /[%+]/.test(url);
    if (!encoded) {
      return void 0;
    }
  }
  const results = /* @__PURE__ */ Object.create(null);
  encoded ??= /[%+]/.test(url);
  let keyIndex = url.indexOf("?", 8);
  while (keyIndex !== -1) {
    const nextKeyIndex = url.indexOf("&", keyIndex + 1);
    let valueIndex = url.indexOf("=", keyIndex);
    if (valueIndex > nextKeyIndex && nextKeyIndex !== -1) {
      valueIndex = -1;
    }
    let name = url.slice(
      keyIndex + 1,
      valueIndex === -1 ? nextKeyIndex === -1 ? void 0 : nextKeyIndex : valueIndex
    );
    if (encoded) {
      name = _decodeURI(name);
    }
    keyIndex = nextKeyIndex;
    if (name === "") {
      continue;
    }
    let value;
    if (valueIndex === -1) {
      value = "";
    } else {
      value = url.slice(valueIndex + 1, nextKeyIndex === -1 ? void 0 : nextKeyIndex);
      if (encoded) {
        value = _decodeURI(value);
      }
    }
    if (multiple) {
      if (!(results[name] && Array.isArray(results[name]))) {
        results[name] = [];
      }
      ;
      results[name].push(value);
    } else {
      results[name] ??= value;
    }
  }
  return key ? results[key] : results;
};
var getQueryParam = _getQueryParam;
var getQueryParams = (url, key) => {
  return _getQueryParam(url, key, true);
};
var decodeURIComponent_ = decodeURIComponent;

// workers/api/node_modules/hono/dist/request.js
var HonoRequest = class {
  /**
   * `.raw` can get the raw Request object.
   *
   * @see {@link https://hono.dev/docs/api/request#raw}
   *
   * @example
   * ```ts
   * // For Cloudflare Workers
   * app.post('/', async (c) => {
   *   const metadata = c.req.raw.cf?.hostMetadata?
   *   ...
   * })
   * ```
   */
  raw;
  #validatedData;
  // Short name of validatedData
  #matchResult;
  routeIndex = 0;
  /**
   * `.path` can get the pathname of the request.
   *
   * @see {@link https://hono.dev/docs/api/request#path}
   *
   * @example
   * ```ts
   * app.get('/about/me', (c) => {
   *   const pathname = c.req.path // `/about/me`
   * })
   * ```
   */
  path;
  bodyCache = {};
  constructor(request, path = "/", matchResult = [[]]) {
    this.raw = request;
    this.path = path;
    this.#matchResult = matchResult;
  }
  param(key) {
    return key ? this.#getDecodedParam(key) : this.#getAllDecodedParams();
  }
  #getDecodedParam(key) {
    const paramKey = this.#matchResult[0][this.routeIndex]?.[1][key];
    const param = this.#getParamValue(paramKey);
    return param && tryDecodeURIComponent(param);
  }
  #getAllDecodedParams() {
    const decoded = {};
    const keys = Object.keys(this.#matchResult[0][this.routeIndex]?.[1] ?? {});
    for (const key of keys) {
      const value = this.#getParamValue(this.#matchResult[0][this.routeIndex][1][key]);
      if (value !== void 0) {
        decoded[key] = tryDecodeURIComponent(value);
      }
    }
    return decoded;
  }
  #getParamValue(paramKey) {
    return this.#matchResult[1] ? this.#matchResult[1][paramKey] : paramKey;
  }
  query(key) {
    return getQueryParam(this.url, key);
  }
  queries(key) {
    return getQueryParams(this.url, key);
  }
  header(name) {
    if (name) {
      return this.raw.headers.get(name) ?? void 0;
    }
    const headerData = /* @__PURE__ */ Object.create(null);
    this.raw.headers.forEach((value, key) => {
      headerData[key] = value;
    });
    return headerData;
  }
  async parseBody(options) {
    return parseBody(this, options);
  }
  #cachedBody = (key) => {
    const { bodyCache, raw: raw2 } = this;
    const cachedBody = bodyCache[key];
    if (cachedBody) {
      return cachedBody;
    }
    for (const anyCachedKey in bodyCache) {
      return bodyCache[anyCachedKey].then((body) => {
        if (anyCachedKey === "json") {
          body = JSON.stringify(body);
        }
        const contentType = anyCachedKey === "formData" ? void 0 : raw2.headers.get("content-type");
        return new Response(body, {
          headers: contentType ? { "Content-Type": contentType } : void 0
        })[key]();
      });
    }
    return bodyCache[key] = raw2[key]();
  };
  /**
   * `.json()` can parse Request body of type `application/json`
   *
   * @see {@link https://hono.dev/docs/api/request#json}
   *
   * @example
   * ```ts
   * app.post('/entry', async (c) => {
   *   const body = await c.req.json()
   * })
   * ```
   */
  json() {
    return this.#cachedBody("text").then((text) => JSON.parse(text));
  }
  /**
   * `.text()` can parse Request body of type `text/plain`
   *
   * @see {@link https://hono.dev/docs/api/request#text}
   *
   * @example
   * ```ts
   * app.post('/entry', async (c) => {
   *   const body = await c.req.text()
   * })
   * ```
   */
  text() {
    return this.#cachedBody("text");
  }
  /**
   * `.arrayBuffer()` parse Request body as an `ArrayBuffer`
   *
   * @see {@link https://hono.dev/docs/api/request#arraybuffer}
   *
   * @example
   * ```ts
   * app.post('/entry', async (c) => {
   *   const body = await c.req.arrayBuffer()
   * })
   * ```
   */
  arrayBuffer() {
    return this.#cachedBody("arrayBuffer");
  }
  /**
   * `.bytes()` parses the request body as a `Uint8Array`.
   *
   * @see {@link https://hono.dev/docs/api/request#bytes}
   *
   * @example
   * ```ts
   * app.post('/entry', async (c) => {
   *   const body = await c.req.bytes()
   * })
   * ```
   */
  bytes() {
    return this.#cachedBody("arrayBuffer").then((buffer) => new Uint8Array(buffer));
  }
  /**
   * Parses the request body as a `Blob`.
   * @example
   * ```ts
   * app.post('/entry', async (c) => {
   *   const body = await c.req.blob();
   * });
   * ```
   * @see https://hono.dev/docs/api/request#blob
   */
  blob() {
    return this.#cachedBody("blob");
  }
  /**
   * Parses the request body as `FormData`.
   * @example
   * ```ts
   * app.post('/entry', async (c) => {
   *   const body = await c.req.formData();
   * });
   * ```
   * @see https://hono.dev/docs/api/request#formdata
   */
  formData() {
    return this.#cachedBody("formData");
  }
  /**
   * Adds validated data to the request.
   *
   * @param target - The target of the validation.
   * @param data - The validated data to add.
   */
  addValidatedData(target, data) {
    ;
    (this.#validatedData ??= {})[target] = data;
  }
  valid(target) {
    return this.#validatedData?.[target];
  }
  /**
   * `.url()` can get the request url strings.
   *
   * @see {@link https://hono.dev/docs/api/request#url}
   *
   * @example
   * ```ts
   * app.get('/about/me', (c) => {
   *   const url = c.req.url // `http://localhost:8787/about/me`
   *   ...
   * })
   * ```
   */
  get url() {
    return this.raw.url;
  }
  /**
   * `.method()` can get the method name of the request.
   *
   * @see {@link https://hono.dev/docs/api/request#method}
   *
   * @example
   * ```ts
   * app.get('/about/me', (c) => {
   *   const method = c.req.method // `GET`
   * })
   * ```
   */
  get method() {
    return this.raw.method;
  }
  get [GET_MATCH_RESULT]() {
    return this.#matchResult;
  }
  /**
   * `.matchedRoutes()` can return a matched route in the handler
   *
   * @deprecated
   *
   * Use matchedRoutes helper defined in "hono/route" instead.
   *
   * @see {@link https://hono.dev/docs/api/request#matchedroutes}
   *
   * @example
   * ```ts
   * app.use('*', async function logger(c, next) {
   *   await next()
   *   c.req.matchedRoutes.forEach(({ handler, method, path }, i) => {
   *     const name = handler.name || (handler.length < 2 ? '[handler]' : '[middleware]')
   *     console.log(
   *       method,
   *       ' ',
   *       path,
   *       ' '.repeat(Math.max(10 - path.length, 0)),
   *       name,
   *       i === c.req.routeIndex ? '<- respond from here' : ''
   *     )
   *   })
   * })
   * ```
   */
  get matchedRoutes() {
    return this.#matchResult[0].map(([[, route]]) => route);
  }
  /**
   * `routePath()` can retrieve the path registered within the handler
   *
   * @deprecated
   *
   * Use routePath helper defined in "hono/route" instead.
   *
   * @see {@link https://hono.dev/docs/api/request#routepath}
   *
   * @example
   * ```ts
   * app.get('/posts/:id', (c) => {
   *   return c.json({ path: c.req.routePath })
   * })
   * ```
   */
  get routePath() {
    return this.#matchResult[0].map(([[, route]]) => route)[this.routeIndex].path;
  }
};

// workers/api/node_modules/hono/dist/utils/html.js
var HtmlEscapedCallbackPhase = {
  Stringify: 1,
  BeforeStream: 2,
  Stream: 3
};
var raw = (value, callbacks) => {
  const escapedString = new String(value);
  escapedString.isEscaped = true;
  escapedString.callbacks = callbacks;
  return escapedString;
};
var resolveCallback = async (str, phase, preserveCallbacks, context, buffer) => {
  if (typeof str === "object" && !(str instanceof String)) {
    if (!(str instanceof Promise)) {
      str = str.toString();
    }
    if (str instanceof Promise) {
      str = await str;
    }
  }
  const callbacks = str.callbacks;
  if (!callbacks?.length) {
    return Promise.resolve(str);
  }
  if (buffer) {
    buffer[0] += str;
  } else {
    buffer = [str];
  }
  const resStr = Promise.all(callbacks.map((c) => c({ phase, buffer, context }))).then(
    (res) => Promise.all(
      res.filter(Boolean).map((str2) => resolveCallback(str2, phase, false, context, buffer))
    ).then(() => buffer[0])
  );
  if (preserveCallbacks) {
    return raw(await resStr, callbacks);
  } else {
    return resStr;
  }
};

// workers/api/node_modules/hono/dist/context.js
var TEXT_PLAIN = "text/plain; charset=UTF-8";
var setDefaultContentType = (contentType, headers) => {
  return {
    "Content-Type": contentType,
    ...headers
  };
};
var createResponseInstance = (body, init) => new Response(body, init);
var Context = class {
  #rawRequest;
  #req;
  /**
   * `.env` can get bindings (environment variables, secrets, KV namespaces, D1 database, R2 bucket etc.) in Cloudflare Workers.
   *
   * @see {@link https://hono.dev/docs/api/context#env}
   *
   * @example
   * ```ts
   * // Environment object for Cloudflare Workers
   * app.get('*', async c => {
   *   const counter = c.env.COUNTER
   * })
   * ```
   */
  env = {};
  #var;
  finalized = false;
  /**
   * `.error` can get the error object from the middleware if the Handler throws an error.
   *
   * @see {@link https://hono.dev/docs/api/context#error}
   *
   * @example
   * ```ts
   * app.use('*', async (c, next) => {
   *   await next()
   *   if (c.error) {
   *     // do something...
   *   }
   * })
   * ```
   */
  error;
  #status;
  #executionCtx;
  #res;
  #layout;
  #renderer;
  #notFoundHandler;
  #preparedHeaders;
  #matchResult;
  #path;
  /**
   * Creates an instance of the Context class.
   *
   * @param req - The Request object.
   * @param options - Optional configuration options for the context.
   */
  constructor(req, options) {
    this.#rawRequest = req;
    if (options) {
      this.#executionCtx = options.executionCtx;
      this.env = options.env;
      this.#notFoundHandler = options.notFoundHandler;
      this.#path = options.path;
      this.#matchResult = options.matchResult;
    }
  }
  /**
   * `.req` is the instance of {@link HonoRequest}.
   */
  get req() {
    this.#req ??= new HonoRequest(this.#rawRequest, this.#path, this.#matchResult);
    return this.#req;
  }
  /**
   * @see {@link https://hono.dev/docs/api/context#event}
   * The FetchEvent associated with the current request.
   *
   * @throws Will throw an error if the context does not have a FetchEvent.
   */
  get event() {
    if (this.#executionCtx && "respondWith" in this.#executionCtx) {
      return this.#executionCtx;
    } else {
      throw Error("This context has no FetchEvent");
    }
  }
  /**
   * @see {@link https://hono.dev/docs/api/context#executionctx}
   * The ExecutionContext associated with the current request.
   *
   * @throws Will throw an error if the context does not have an ExecutionContext.
   */
  get executionCtx() {
    if (this.#executionCtx) {
      return this.#executionCtx;
    } else {
      throw Error("This context has no ExecutionContext");
    }
  }
  /**
   * @see {@link https://hono.dev/docs/api/context#res}
   * The Response object for the current request.
   */
  get res() {
    return this.#res ||= createResponseInstance(null, {
      headers: this.#preparedHeaders ??= new Headers()
    });
  }
  /**
   * Sets the Response object for the current request.
   *
   * @param _res - The Response object to set.
   */
  set res(_res) {
    if (this.#res && _res) {
      _res = createResponseInstance(_res.body, _res);
      for (const [k, v] of this.#res.headers.entries()) {
        if (k === "content-type") {
          continue;
        }
        if (k === "set-cookie") {
          const cookies = this.#res.headers.getSetCookie();
          _res.headers.delete("set-cookie");
          for (const cookie of cookies) {
            _res.headers.append("set-cookie", cookie);
          }
        } else {
          _res.headers.set(k, v);
        }
      }
    }
    this.#res = _res;
    this.finalized = true;
  }
  /**
   * `.render()` can create a response within a layout.
   *
   * @see {@link https://hono.dev/docs/api/context#render-setrenderer}
   *
   * @example
   * ```ts
   * app.get('/', (c) => {
   *   return c.render('Hello!')
   * })
   * ```
   */
  render = (...args) => {
    this.#renderer ??= (content) => this.html(content);
    return this.#renderer(...args);
  };
  /**
   * Sets the layout for the response.
   *
   * @param layout - The layout to set.
   * @returns The layout function.
   */
  setLayout = (layout) => this.#layout = layout;
  /**
   * Gets the current layout for the response.
   *
   * @returns The current layout function.
   */
  getLayout = () => this.#layout;
  /**
   * `.setRenderer()` can set the layout in the custom middleware.
   *
   * @see {@link https://hono.dev/docs/api/context#render-setrenderer}
   *
   * @example
   * ```tsx
   * app.use('*', async (c, next) => {
   *   c.setRenderer((content) => {
   *     return c.html(
   *       <html>
   *         <body>
   *           <p>{content}</p>
   *         </body>
   *       </html>
   *     )
   *   })
   *   await next()
   * })
   * ```
   */
  setRenderer = (renderer) => {
    this.#renderer = renderer;
  };
  /**
   * `.header()` can set headers.
   *
   * @see {@link https://hono.dev/docs/api/context#header}
   *
   * @example
   * ```ts
   * app.get('/welcome', (c) => {
   *   // Set headers
   *   c.header('X-Message', 'Hello!')
   *   c.header('Content-Type', 'text/plain')
   *
   *   // Append multiple headers using the append option (e.g. Vary)
   *   c.header('Vary', 'Accept-Encoding', { append: true })
   *   c.header('Vary', 'User-Agent', { append: true })
   *
   *   return c.body('Thank you for coming')
   * })
   * ```
   */
  header = (name, value, options) => {
    if (this.finalized) {
      this.#res = createResponseInstance(this.#res.body, this.#res);
    }
    const headers = this.#res ? this.#res.headers : this.#preparedHeaders ??= new Headers();
    if (value === void 0) {
      headers.delete(name);
    } else if (options?.append) {
      headers.append(name, value);
    } else {
      headers.set(name, value);
    }
  };
  status = (status) => {
    this.#status = status;
  };
  /**
   * `.set()` can set the value specified by the key.
   *
   * @see {@link https://hono.dev/docs/api/context#set-get}
   *
   * @example
   * ```ts
   * app.use('*', async (c, next) => {
   *   c.set('message', 'Hono is hot!!')
   *   await next()
   * })
   * ```
   */
  set = (key, value) => {
    this.#var ??= /* @__PURE__ */ new Map();
    this.#var.set(key, value);
  };
  /**
   * `.get()` can use the value specified by the key.
   *
   * @see {@link https://hono.dev/docs/api/context#set-get}
   *
   * @example
   * ```ts
   * app.get('/', (c) => {
   *   const message = c.get('message')
   *   return c.text(`The message is "${message}"`)
   * })
   * ```
   */
  get = (key) => {
    return this.#var ? this.#var.get(key) : void 0;
  };
  /**
   * `.var` can access the value of a variable.
   *
   * @see {@link https://hono.dev/docs/api/context#var}
   *
   * @example
   * ```ts
   * const result = c.var.client.oneMethod()
   * ```
   */
  // c.var.propName is a read-only
  get var() {
    if (!this.#var) {
      return {};
    }
    return Object.fromEntries(this.#var);
  }
  #newResponse(data, arg, headers) {
    let responseHeaders = this.#res ? new Headers(this.#res.headers) : this.#preparedHeaders;
    if (typeof arg === "object" && arg.headers) {
      responseHeaders ??= new Headers();
      for (const [key, value] of new Headers(arg.headers)) {
        if (key === "set-cookie") {
          responseHeaders.append(key, value);
        } else {
          responseHeaders.set(key, value);
        }
      }
    }
    if (headers) {
      if (!responseHeaders) {
        let count = 0;
        for (const k in headers) {
          if (++count > 1 || typeof headers[k] !== "string") {
            responseHeaders = new Headers();
            break;
          }
        }
      }
      if (responseHeaders) {
        for (const k in headers) {
          const v = headers[k];
          if (typeof v === "string") {
            responseHeaders.set(k, v);
          } else {
            responseHeaders.delete(k);
            for (const v2 of v) {
              responseHeaders.append(k, v2);
            }
          }
        }
      }
    }
    const status = typeof arg === "number" ? arg : arg?.status ?? this.#status;
    return createResponseInstance(data, {
      status,
      headers: responseHeaders ?? headers
    });
  }
  newResponse = (...args) => this.#newResponse(...args);
  /**
   * `.body()` can return the HTTP response.
   * You can set headers with `.header()` and set HTTP status code with `.status`.
   * This can also be set in `.text()`, `.json()` and so on.
   *
   * @see {@link https://hono.dev/docs/api/context#body}
   *
   * @example
   * ```ts
   * app.get('/welcome', (c) => {
   *   // Set headers
   *   c.header('X-Message', 'Hello!')
   *   c.header('Content-Type', 'text/plain')
   *   // Set HTTP status code
   *   c.status(201)
   *
   *   // Return the response body
   *   return c.body('Thank you for coming')
   * })
   * ```
   */
  body = (data, arg, headers) => this.#newResponse(data, arg, headers);
  /**
   * `.text()` can render text as `Content-Type:text/plain`.
   *
   * @see {@link https://hono.dev/docs/api/context#text}
   *
   * @example
   * ```ts
   * app.get('/say', (c) => {
   *   return c.text('Hello!')
   * })
   * ```
   */
  text = (text, arg, headers) => {
    return !this.#preparedHeaders && !this.#status && !arg && !headers && !this.finalized ? new Response(text) : this.#newResponse(
      text,
      arg,
      setDefaultContentType(TEXT_PLAIN, headers)
    );
  };
  /**
   * `.json()` can render JSON as `Content-Type:application/json`.
   *
   * @see {@link https://hono.dev/docs/api/context#json}
   *
   * @example
   * ```ts
   * app.get('/api', (c) => {
   *   return c.json({ message: 'Hello!' })
   * })
   * ```
   */
  json = (object, arg, headers) => {
    return this.#newResponse(
      JSON.stringify(object),
      arg,
      setDefaultContentType("application/json", headers)
    );
  };
  html = (html, arg, headers) => {
    const res = (html2) => this.#newResponse(html2, arg, setDefaultContentType("text/html; charset=UTF-8", headers));
    return typeof html === "object" ? resolveCallback(html, HtmlEscapedCallbackPhase.Stringify, false, {}).then(res) : res(html);
  };
  /**
   * `.redirect()` can Redirect, default status code is 302.
   *
   * @see {@link https://hono.dev/docs/api/context#redirect}
   *
   * @example
   * ```ts
   * app.get('/redirect', (c) => {
   *   return c.redirect('/')
   * })
   * app.get('/redirect-permanently', (c) => {
   *   return c.redirect('/', 301)
   * })
   * ```
   */
  redirect = (location, status) => {
    const locationString = String(location);
    this.header(
      "Location",
      // Multibytes should be encoded
      // eslint-disable-next-line no-control-regex
      !/[^\x00-\xFF]/.test(locationString) ? locationString : encodeURI(locationString)
    );
    return this.newResponse(null, status ?? 302);
  };
  /**
   * `.notFound()` can return the Not Found Response.
   *
   * @see {@link https://hono.dev/docs/api/context#notfound}
   *
   * @example
   * ```ts
   * app.get('/notfound', (c) => {
   *   return c.notFound()
   * })
   * ```
   */
  notFound = () => {
    this.#notFoundHandler ??= () => createResponseInstance();
    return this.#notFoundHandler(this);
  };
};

// workers/api/node_modules/hono/dist/router.js
var METHOD_NAME_ALL = "ALL";
var METHOD_NAME_ALL_LOWERCASE = "all";
var METHODS = ["get", "post", "put", "delete", "options", "patch", "query"];
var MESSAGE_MATCHER_IS_ALREADY_BUILT = "Can not add a route since the matcher is already built.";
var UnsupportedPathError = class extends Error {
};

// workers/api/node_modules/hono/dist/utils/constants.js
var COMPOSED_HANDLER = "__COMPOSED_HANDLER";

// workers/api/node_modules/hono/dist/hono-base.js
var notFoundHandler = (c) => {
  return c.text("404 Not Found", 404);
};
var errorHandler = (err, c) => {
  if ("getResponse" in err) {
    const res = err.getResponse();
    return c.newResponse(res.body, res);
  }
  console.error(err);
  return c.text("Internal Server Error", 500);
};
var Hono = class _Hono {
  get;
  post;
  put;
  delete;
  options;
  patch;
  query;
  all;
  on;
  use;
  /*
    This class is like an abstract class and does not have a router.
    To use it, inherit the class and implement router in the constructor.
  */
  router;
  getPath;
  // Cannot use `#` because it requires visibility at JavaScript runtime.
  _basePath = "/";
  #path = "/";
  routes = [];
  constructor(options = {}) {
    const allMethods = [...METHODS, METHOD_NAME_ALL_LOWERCASE];
    allMethods.forEach((method) => {
      this[method] = (args1, ...args) => {
        const methodName = method.toUpperCase();
        if (typeof args1 === "string") {
          this.#path = args1;
        } else {
          this.#addRoute(methodName, this.#path, args1);
        }
        args.forEach((handler) => {
          this.#addRoute(methodName, this.#path, handler);
        });
        return this;
      };
    });
    this.on = (method, path, ...handlers) => {
      for (const p of [path].flat()) {
        this.#path = p;
        for (const m of [method].flat()) {
          const methodName = m.toUpperCase();
          for (const handler of handlers) {
            this.#addRoute(methodName, this.#path, handler);
          }
        }
      }
      return this;
    };
    this.use = (arg1, ...handlers) => {
      if (typeof arg1 === "string") {
        this.#path = arg1;
      } else {
        this.#path = "*";
        handlers.unshift(arg1);
      }
      handlers.forEach((handler) => {
        this.#addRoute(METHOD_NAME_ALL, this.#path, handler);
      });
      return this;
    };
    const { strict, ...optionsWithoutStrict } = options;
    Object.assign(this, optionsWithoutStrict);
    this.getPath = strict ?? true ? options.getPath ?? getPath : getPathNoStrict;
  }
  #clone() {
    const clone = new _Hono({
      router: this.router,
      getPath: this.getPath
    });
    clone.errorHandler = this.errorHandler;
    clone.#notFoundHandler = this.#notFoundHandler;
    clone.routes = this.routes;
    return clone;
  }
  #notFoundHandler = notFoundHandler;
  // Cannot use `#` because it requires visibility at JavaScript runtime.
  errorHandler = errorHandler;
  /**
   * `.route()` allows grouping other Hono instance in routes.
   *
   * @see {@link https://hono.dev/docs/api/routing#grouping}
   *
   * @param {string} path - base Path
   * @param {Hono} app - other Hono instance
   * @returns {Hono} routed Hono instance
   *
   * @example
   * ```ts
   * const app = new Hono()
   * const app2 = new Hono()
   *
   * app2.get("/user", (c) => c.text("user"))
   * app.route("/api", app2) // GET /api/user
   * ```
   */
  route(path, app2) {
    const subApp = this.basePath(path);
    app2.routes.map((r) => {
      let handler;
      if (app2.errorHandler === errorHandler) {
        handler = r.handler;
      } else {
        handler = async (c, next) => (await compose([], app2.errorHandler)(c, () => r.handler(c, next))).res;
        handler[COMPOSED_HANDLER] = r.handler;
      }
      subApp.#addRoute(r.method, r.path, handler, r.basePath);
    });
    return this;
  }
  /**
   * `.basePath()` allows base paths to be specified.
   *
   * @see {@link https://hono.dev/docs/api/routing#base-path}
   *
   * @param {string} path - base Path
   * @returns {Hono} changed Hono instance
   *
   * @example
   * ```ts
   * const api = new Hono().basePath('/api')
   * ```
   */
  basePath(path) {
    const subApp = this.#clone();
    subApp._basePath = mergePath(this._basePath, path);
    return subApp;
  }
  /**
   * `.onError()` handles an error and returns a customized Response.
   *
   * @see {@link https://hono.dev/docs/api/hono#error-handling}
   *
   * @param {ErrorHandler} handler - request Handler for error
   * @returns {Hono} changed Hono instance
   *
   * @example
   * ```ts
   * app.onError((err, c) => {
   *   console.error(`${err}`)
   *   return c.text('Custom Error Message', 500)
   * })
   * ```
   */
  onError = (handler) => {
    this.errorHandler = handler;
    return this;
  };
  /**
   * `.notFound()` allows you to customize a Not Found Response.
   *
   * @see {@link https://hono.dev/docs/api/hono#not-found}
   *
   * @param {NotFoundHandler} handler - request handler for not-found
   * @returns {Hono} changed Hono instance
   *
   * @example
   * ```ts
   * app.notFound((c) => {
   *   return c.text('Custom 404 Message', 404)
   * })
   * ```
   */
  notFound = (handler) => {
    this.#notFoundHandler = handler;
    return this;
  };
  /**
   * `.mount()` allows you to mount applications built with other frameworks into your Hono application.
   *
   * @see {@link https://hono.dev/docs/api/hono#mount}
   *
   * @param {string} path - base Path
   * @param {Function} applicationHandler - other Request Handler
   * @param {MountOptions} [options] - options of `.mount()`
   * @returns {Hono} mounted Hono instance
   *
   * @example
   * ```ts
   * import { Router as IttyRouter } from 'itty-router'
   * import { Hono } from 'hono'
   * // Create itty-router application
   * const ittyRouter = IttyRouter()
   * // GET /itty-router/hello
   * ittyRouter.get('/hello', () => new Response('Hello from itty-router'))
   *
   * const app = new Hono()
   * app.mount('/itty-router', ittyRouter.handle)
   * ```
   *
   * @example
   * ```ts
   * const app = new Hono()
   * // Send the request to another application without modification.
   * app.mount('/app', anotherApp, {
   *   replaceRequest: (req) => req,
   * })
   * ```
   */
  mount(path, applicationHandler, options) {
    let replaceRequest;
    let optionHandler;
    if (options) {
      if (typeof options === "function") {
        optionHandler = options;
      } else {
        optionHandler = options.optionHandler;
        if (options.replaceRequest === false) {
          replaceRequest = (request) => request;
        } else {
          replaceRequest = options.replaceRequest;
        }
      }
    }
    const getOptions = optionHandler ? (c) => {
      const options2 = optionHandler(c);
      return Array.isArray(options2) ? options2 : [options2];
    } : (c) => {
      let executionContext = void 0;
      try {
        executionContext = c.executionCtx;
      } catch {
      }
      return [c.env, executionContext];
    };
    replaceRequest ||= (() => {
      const mergedPath = mergePath(this._basePath, path);
      const pathPrefixLength = mergedPath === "/" ? 0 : mergedPath.length;
      return (request) => {
        const url = new URL(request.url);
        url.pathname = this.getPath(request).slice(pathPrefixLength) || "/";
        return new Request(url, request);
      };
    })();
    const handler = async (c, next) => {
      const res = await applicationHandler(replaceRequest(c.req.raw), ...getOptions(c));
      if (res) {
        return res;
      }
      await next();
    };
    this.#addRoute(METHOD_NAME_ALL, mergePath(path, "*"), handler);
    return this;
  }
  #addRoute(method, path, handler, baseRoutePath) {
    path = mergePath(this._basePath, path);
    const r = {
      basePath: baseRoutePath !== void 0 ? mergePath(this._basePath, baseRoutePath) : this._basePath,
      path,
      method,
      handler
    };
    this.router.add(method, path, [handler, r]);
    this.routes.push(r);
  }
  #handleError(err, c) {
    if (err instanceof Error) {
      return this.errorHandler(err, c);
    }
    throw err;
  }
  #dispatch(request, executionCtx, env, method) {
    if (method === "HEAD") {
      return (async () => new Response(null, await this.#dispatch(request, executionCtx, env, "GET")))();
    }
    const path = this.getPath(request, { env });
    const matchResult = this.router.match(method, path);
    const c = new Context(request, {
      path,
      matchResult,
      env,
      executionCtx,
      notFoundHandler: this.#notFoundHandler
    });
    if (matchResult[0].length === 1) {
      let res;
      try {
        res = matchResult[0][0][0][0](c, async () => {
          c.res = await this.#notFoundHandler(c);
        });
      } catch (err) {
        return this.#handleError(err, c);
      }
      return res instanceof Promise ? res.then(
        (resolved) => resolved || (c.finalized ? c.res : this.#notFoundHandler(c))
      ).catch((err) => this.#handleError(err, c)) : res ?? this.#notFoundHandler(c);
    }
    const composed = compose(matchResult[0], this.errorHandler, this.#notFoundHandler);
    return (async () => {
      try {
        const context = await composed(c);
        if (!context.finalized) {
          throw new Error(
            "Context is not finalized. Did you forget to return a Response object or `await next()`?"
          );
        }
        return context.res;
      } catch (err) {
        return this.#handleError(err, c);
      }
    })();
  }
  /**
   * `.fetch()` will be entry point of your app.
   *
   * @see {@link https://hono.dev/docs/api/hono#fetch}
   *
   * @param {Request} request - request Object of request
   * @param {Env} env - env Object
   * @param {ExecutionContext} executionCtx - context of execution
   * @returns {Response | Promise<Response>} response of request
   *
   */
  fetch = (request, ...rest) => {
    return this.#dispatch(request, rest[1], rest[0], request.method);
  };
  /**
   * `.request()` is a useful method for testing.
   * You can pass a URL or pathname to send a GET request.
   * app will return a Response object.
   * ```ts
   * test('GET /hello is ok', async () => {
   *   const res = await app.request('/hello')
   *   expect(res.status).toBe(200)
   * })
   * ```
   * @see https://hono.dev/docs/api/hono#request
   */
  request = (input, requestInit, Env, executionCtx) => {
    if (input instanceof Request) {
      return this.fetch(requestInit ? new Request(input, requestInit) : input, Env, executionCtx);
    }
    input = input.toString();
    return this.fetch(
      new Request(
        /^https?:\/\//.test(input) ? input : `http://localhost${mergePath("/", input)}`,
        requestInit
      ),
      Env,
      executionCtx
    );
  };
  /**
   * `.fire()` automatically adds a global fetch event listener.
   * This can be useful for environments that adhere to the Service Worker API, such as non-ES module Cloudflare Workers.
   * @deprecated
   * Use `fire` from `hono/service-worker` instead.
   * ```ts
   * import { Hono } from 'hono'
   * import { fire } from 'hono/service-worker'
   *
   * const app = new Hono()
   * // ...
   * fire(app)
   * ```
   * @see https://hono.dev/docs/api/hono#fire
   * @see https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
   * @see https://developers.cloudflare.com/workers/reference/migrate-to-module-workers/
   */
  fire = () => {
    addEventListener("fetch", (event) => {
      event.respondWith(this.#dispatch(event.request, event, void 0, event.request.method));
    });
  };
};

// workers/api/node_modules/hono/dist/router/utils.js
var createNullObject = () => /* @__PURE__ */ Object.create(null);

// workers/api/node_modules/hono/dist/router/reg-exp-router/matcher.js
var emptyParam = [];
function match(method, path) {
  const matchers = this.buildAllMatchers();
  const match2 = (method2, path2) => {
    const matcher = matchers[method2] || matchers[METHOD_NAME_ALL];
    const staticMatch = matcher[2][path2];
    if (staticMatch) {
      return staticMatch;
    }
    const match3 = path2.match(matcher[0]);
    if (!match3) {
      return [[], emptyParam];
    }
    const index = match3.indexOf("", 1);
    return [matcher[1][index], match3];
  };
  this.match = match2;
  return match2(method, path);
}

// workers/api/node_modules/hono/dist/router/reg-exp-router/node.js
var LABEL_REG_EXP_STR = "[^/]+";
var ONLY_WILDCARD_REG_EXP_STR = ".*";
var TAIL_WILDCARD_REG_EXP_STR = "(?:|/.*)";
var PATH_ERROR = /* @__PURE__ */ Symbol();
var regExpMetaChars = new Set(".\\+*[^]$()");
function compareKey(a, b) {
  if (a.length === 1) {
    return b.length === 1 ? a < b ? -1 : 1 : -1;
  }
  if (b.length === 1) {
    return 1;
  }
  if (a === ONLY_WILDCARD_REG_EXP_STR || a === TAIL_WILDCARD_REG_EXP_STR) {
    return b === TAIL_WILDCARD_REG_EXP_STR ? -1 : 1;
  } else if (b === ONLY_WILDCARD_REG_EXP_STR || b === TAIL_WILDCARD_REG_EXP_STR) {
    return -1;
  }
  if (a === LABEL_REG_EXP_STR) {
    return 1;
  } else if (b === LABEL_REG_EXP_STR) {
    return -1;
  }
  return a.length === b.length ? a < b ? -1 : 1 : b.length - a.length;
}
var Node = class _Node {
  // handler index of a dynamic path, or -1 for a static path terminal
  #index;
  #varIndex;
  #children = createNullObject();
  insert(tokens, index, paramMap, context, isStatic) {
    let node = this;
    for (let i = 0, len = tokens.length; i < len; i++) {
      const token = tokens[i];
      const pattern = token.length === 1 ? token === "*" ? i === len - 1 ? ["", "", ONLY_WILDCARD_REG_EXP_STR] : ["", "", LABEL_REG_EXP_STR] : null : token === "/*" ? ["", "", TAIL_WILDCARD_REG_EXP_STR] : token.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
      let nextNode;
      if (pattern) {
        const name = pattern[1];
        let regexpStr = pattern[2] || LABEL_REG_EXP_STR;
        if (name && pattern[2]) {
          if (regexpStr === ".*") {
            throw PATH_ERROR;
          }
          regexpStr = regexpStr.replace(/^\((?!\?:)(?=[^)]+\)$)/, "(?:");
          if (/\((?!\?:)/.test(regexpStr)) {
            throw PATH_ERROR;
          }
          if (regexpStr.length === 1 && regExpMetaChars.has(regexpStr)) {
            throw PATH_ERROR;
          }
        }
        nextNode = node.#children[regexpStr];
        if (!nextNode) {
          if (regexpStr !== ONLY_WILDCARD_REG_EXP_STR && regexpStr !== TAIL_WILDCARD_REG_EXP_STR) {
            for (const k in node.#children) {
              if (
                // a single-char pattern coexists with single-char literals as a literal does
                (regexpStr.length > 1 || k.length > 1) && k !== ONLY_WILDCARD_REG_EXP_STR && k !== TAIL_WILDCARD_REG_EXP_STR
              ) {
                throw PATH_ERROR;
              }
            }
          }
          nextNode = node.#children[regexpStr] = new _Node();
        }
        if (name !== "") {
          nextNode.#varIndex ??= context.varIndex++;
          paramMap.push([name, nextNode.#varIndex]);
        }
      } else {
        nextNode = node.#children[token];
        if (!nextNode) {
          for (const k in node.#children) {
            if (k.length > 1 && k !== ONLY_WILDCARD_REG_EXP_STR && k !== TAIL_WILDCARD_REG_EXP_STR) {
              throw PATH_ERROR;
            }
          }
          nextNode = node.#children[token] = new _Node();
        }
      }
      node = nextNode;
    }
    if (node.#index !== void 0) {
      throw PATH_ERROR;
    }
    node.#index = isStatic ? -1 : index;
  }
  buildRegExpStr() {
    const childKeys = Object.keys(this.#children).sort(compareKey);
    const strList = childKeys.map((k) => {
      const c = this.#children[k];
      const childStr = c.buildRegExpStr();
      return childStr === "" ? "" : (typeof c.#varIndex === "number" ? `(${k})@${c.#varIndex}` : regExpMetaChars.has(k) ? `\\${k}` : k) + childStr;
    }).filter(Boolean);
    if (typeof this.#index === "number" && this.#index !== -1) {
      strList.unshift(`#${this.#index}`);
    }
    if (strList.length === 0) {
      return "";
    }
    if (strList.length === 1) {
      return strList[0];
    }
    return "(?:" + strList.join("|") + ")";
  }
};

// workers/api/node_modules/hono/dist/router/reg-exp-router/trie.js
var Trie = class {
  #context = { varIndex: 0 };
  #root = new Node();
  #index = 0;
  // dynamic path -> [handler index, param assoc]; static paths are not registered
  paths = createNullObject();
  insert(path, isStatic) {
    if (isStatic) {
      this.#root.insert(path.split(""), 0, [], this.#context, true);
      return;
    }
    const paramAssoc = [];
    const groups = [];
    let markedPath = path;
    for (let i = 0; ; ) {
      let replaced = false;
      markedPath = markedPath.replace(/\{[^}]+\}/g, (m) => {
        const mark = `@\\${i}`;
        groups[i] = [mark, m];
        i++;
        replaced = true;
        return mark;
      });
      if (!replaced) {
        break;
      }
    }
    const tokens = markedPath.match(/(?::[^\/]+)|(?:\/\*$)|./g) || [];
    for (let i = groups.length - 1; i >= 0; i--) {
      const [mark] = groups[i];
      for (let j = tokens.length - 1; j >= 0; j--) {
        if (tokens[j].indexOf(mark) !== -1) {
          tokens[j] = tokens[j].replace(mark, groups[i][1]);
          break;
        }
      }
    }
    this.#root.insert(tokens, this.#index, paramAssoc, this.#context, false);
    this.paths[path] = [this.#index++, paramAssoc];
  }
  buildRegExp() {
    let regexp = this.#root.buildRegExpStr();
    if (regexp === "") {
      return [/^$/, [], []];
    }
    let captureIndex = 0;
    const indexReplacementMap = [];
    const paramReplacementMap = [];
    regexp = regexp.replace(/#(\d+)|@(\d+)|\.\*\$/g, (_, handlerIndex, paramIndex) => {
      if (handlerIndex !== void 0) {
        indexReplacementMap[++captureIndex] = Number(handlerIndex);
        return "$()";
      }
      if (paramIndex !== void 0) {
        paramReplacementMap[Number(paramIndex)] = ++captureIndex;
        return "";
      }
      return "";
    });
    return [new RegExp(`^${regexp}`), indexReplacementMap, paramReplacementMap];
  }
};

// workers/api/node_modules/hono/dist/router/reg-exp-router/router.js
var wildcardRegExpCache = createNullObject();
function buildWildcardRegExp(path) {
  return wildcardRegExpCache[path] ??= new RegExp(
    `^${path.replace(
      /\/:[^/{}]+(?:\{\[\^\/]\+})?(?=[/{]|$)|\/?\*$|([.\\+*[^\]$()?{}|])/g,
      (match2, metaChar) => metaChar ? `\\${metaChar}` : match2 === "/*" ? TAIL_WILDCARD_REG_EXP_STR : match2 === "*" ? ONLY_WILDCARD_REG_EXP_STR : `/:${LABEL_REG_EXP_STR}`
    )}$`
  );
}
function findMiddleware(middleware, path) {
  for (const k of Object.keys(middleware).sort((a, b) => b.length - a.length)) {
    if (buildWildcardRegExp(k).test(path)) {
      return [...middleware[k]];
    }
  }
  return void 0;
}
var RegExpRouter = class {
  name = "RegExpRouter";
  #middleware;
  #routes;
  #tries;
  constructor() {
    this.#middleware = { [METHOD_NAME_ALL]: createNullObject() };
    this.#routes = { [METHOD_NAME_ALL]: createNullObject() };
    this.#tries = { [METHOD_NAME_ALL]: new Trie() };
  }
  #insertPath(method, path) {
    try {
      this.#tries[method].insert(path, !/\*|\/:/.test(path));
    } catch (e) {
      throw e === PATH_ERROR ? new UnsupportedPathError(path) : e;
    }
  }
  add(method, path, handler) {
    const middleware = this.#middleware;
    const routes = this.#routes;
    if (!middleware) {
      throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    }
    if (!middleware[method]) {
      this.#tries[method] = new Trie();
      for (const handlerMap of [middleware, routes]) {
        handlerMap[method] = createNullObject();
        for (const p in handlerMap[METHOD_NAME_ALL]) {
          handlerMap[method][p] = [...handlerMap[METHOD_NAME_ALL][p]];
          this.#insertPath(method, p);
        }
      }
    }
    if (path === "/*") {
      path = "*";
    }
    const methods = method === METHOD_NAME_ALL ? Object.keys(middleware) : [method];
    if (/\*$/.test(path)) {
      const re = buildWildcardRegExp(path);
      for (const m of methods) {
        if (!middleware[m][path]) {
          this.#insertPath(m, path);
          middleware[m][path] = findMiddleware(middleware[m], path) || findMiddleware(middleware[METHOD_NAME_ALL], path) || [];
        }
      }
      for (const handlerMap of [middleware, routes]) {
        for (const m of methods) {
          for (const p in handlerMap[m]) {
            re.test(p) && handlerMap[m][p].push([handler, path]);
          }
        }
      }
      return;
    }
    const paths = checkOptionalParameter(path) || [path];
    for (const path2 of paths) {
      for (const m of methods) {
        if (!routes[m][path2]) {
          this.#insertPath(m, path2);
          routes[m][path2] = findMiddleware(middleware[m], path2) || findMiddleware(middleware[METHOD_NAME_ALL], path2) || [];
        }
        routes[m][path2].push([handler, path2]);
      }
    }
  }
  match = match;
  buildAllMatchers() {
    const matchers = createNullObject();
    for (const method of Object.keys(this.#routes)) {
      matchers[method] = this.#buildMatcher(method);
    }
    this.#middleware = this.#routes = this.#tries = void 0;
    wildcardRegExpCache = createNullObject();
    return matchers;
  }
  #buildMatcher(method) {
    const middleware = this.#middleware[method];
    const routes = this.#routes[method];
    const trie = this.#tries[method];
    const staticMap = createNullObject();
    const handlerData = [];
    const [regexp, indexReplacementMap, paramReplacementMap] = trie.buildRegExp();
    for (const r of [middleware, routes]) {
      for (const path in r) {
        const handlers = r[path];
        const pathData = trie.paths[path];
        if (!pathData) {
          staticMap[path] = [handlers.map(([h]) => [h, createNullObject()]), emptyParam];
          continue;
        }
        handlerData[pathData[0]] = handlers.map(([h, handlerPath]) => [
          h,
          trie.paths[handlerPath][1].reduceRight((map, [key], i) => {
            map[key] = paramReplacementMap[pathData[1][i][1]];
            return map;
          }, createNullObject())
        ]);
      }
    }
    return [regexp, indexReplacementMap.map((i) => handlerData[i]), staticMap];
  }
};

// workers/api/node_modules/hono/dist/router/smart-router/router.js
var SmartRouter = class {
  name = "SmartRouter";
  #routers = [];
  #routes = [];
  constructor(init) {
    this.#routers = init.routers;
  }
  add(method, path, handler) {
    if (!this.#routes) {
      throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    }
    this.#routes.push([method, path, handler]);
  }
  match(method, path) {
    if (!this.#routes) {
      throw new Error("Fatal error");
    }
    const routers = this.#routers;
    const routes = this.#routes;
    const len = routers.length;
    let i = 0;
    let res;
    for (; i < len; i++) {
      const router = routers[i];
      try {
        for (let i2 = 0, len2 = routes.length; i2 < len2; i2++) {
          router.add(...routes[i2]);
        }
        res = router.match(method, path);
      } catch (e) {
        if (e instanceof UnsupportedPathError) {
          continue;
        }
        throw e;
      }
      this.match = router.match.bind(router);
      this.#routers = [router];
      this.#routes = void 0;
      break;
    }
    if (i === len) {
      throw new Error("Fatal error");
    }
    this.name = `SmartRouter + ${this.activeRouter.name}`;
    return res;
  }
  get activeRouter() {
    if (this.#routes || this.#routers.length !== 1) {
      throw new Error("No active router has been determined yet.");
    }
    return this.#routers[0];
  }
};

// workers/api/node_modules/hono/dist/router/trie-router/node.js
var emptyParams = createNullObject();
var order = 0;
var Node2 = class _Node2 {
  #methods = [];
  #children = createNullObject();
  #patterns = [];
  #pattern;
  #params = emptyParams;
  insert(method, path, handler) {
    let curNode = this;
    const parts = splitRoutingPath(path);
    const possibleKeys = /* @__PURE__ */ new Set();
    let i = 0;
    for (const p of parts) {
      const nextP = parts[++i];
      const pattern = getPattern(p, nextP) || (nextP === void 0 && p && p.indexOf("*") === p.length - 1 ? p : null);
      const isParam = Array.isArray(pattern);
      const key = isParam ? pattern[0] : pattern || p;
      const child = curNode.#children[key] ||= new _Node2();
      if (pattern && !child.#pattern) {
        child.#pattern = pattern;
        curNode.#patterns.push(child);
      }
      curNode = child;
      if (isParam) {
        possibleKeys.add(pattern[1]);
      }
    }
    curNode.#methods.push({
      [method]: {
        handler,
        possibleKeys: [...possibleKeys],
        score: ++order
      }
    });
  }
  #pushHandlerSets(handlerSets, node, method, nodeParams, params) {
    for (let i = 0, len = node.#methods.length; i < len; i++) {
      const m = node.#methods[i];
      const handlerSet = m[method] || m[METHOD_NAME_ALL];
      if (handlerSet) {
        handlerSet.params = createNullObject();
        handlerSets.push(handlerSet);
        for (let i2 = 0, len2 = handlerSet.possibleKeys.length; i2 < len2; i2++) {
          const key = handlerSet.possibleKeys[i2];
          handlerSet.params[key] = params?.[key] && !i2 ? params[key] : nodeParams[key] ?? params?.[key];
        }
      }
    }
  }
  search(method, path) {
    const handlerSets = [];
    this.#params = emptyParams;
    const curNode = this;
    let curNodes = [curNode];
    const parts = splitPath(path);
    const curNodesQueue = [];
    const len = parts.length;
    let partOffsets = null;
    for (let i = 0; i < len; i++) {
      const part = parts[i];
      const isLast = i === len - 1;
      const tempNodes = [];
      for (let j = 0, len2 = curNodes.length; j < len2; j++) {
        const node = curNodes[j];
        const nextNode = node.#children[part];
        if (nextNode) {
          nextNode.#params = node.#params;
          if (isLast) {
            if (nextNode.#children["*"]) {
              this.#pushHandlerSets(handlerSets, nextNode.#children["*"], method, node.#params);
            }
            this.#pushHandlerSets(handlerSets, nextNode, method, node.#params);
          } else {
            tempNodes.push(nextNode);
          }
        }
        for (const child of node.#patterns) {
          const pattern = child.#pattern;
          const params = node.#params === emptyParams ? {} : { ...node.#params };
          if (typeof pattern === "string") {
            if (pattern === "*" || part.startsWith(pattern.slice(0, -1))) {
              this.#pushHandlerSets(handlerSets, child, method, node.#params);
              if (pattern === "*") {
                child.#params = params;
                tempNodes.push(child);
              }
            }
            continue;
          }
          const [, name, matcher] = pattern;
          if (!part && matcher === true) {
            continue;
          }
          if (matcher !== true) {
            if (!partOffsets) {
              partOffsets = [];
              let offset = path[0] === "/" ? 1 : 0;
              for (let p = 0; p < len; p++) {
                partOffsets[p] = offset;
                offset += parts[p].length + 1;
              }
            }
            const restPathString = path.slice(partOffsets[i]);
            const m = matcher.exec(restPathString);
            if (m) {
              params[name] = m[0];
              this.#pushHandlerSets(handlerSets, child, method, node.#params, params);
              if (m[0].length === restPathString.length && child.#children["*"]) {
                this.#pushHandlerSets(
                  handlerSets,
                  child.#children["*"],
                  method,
                  node.#params,
                  params
                );
              }
              for (const _ in child.#children) {
                child.#params = params;
                const componentCount = m[0].match(/\//g)?.length ?? 0;
                const targetCurNodes = curNodesQueue[componentCount] ||= [];
                targetCurNodes.push(child);
                break;
              }
              continue;
            }
          }
          if (matcher === true || matcher.test(part)) {
            params[name] = part;
            if (isLast) {
              this.#pushHandlerSets(handlerSets, child, method, params, node.#params);
              if (child.#children["*"]) {
                this.#pushHandlerSets(
                  handlerSets,
                  child.#children["*"],
                  method,
                  params,
                  node.#params
                );
              }
            } else {
              child.#params = params;
              tempNodes.push(child);
            }
          }
        }
      }
      const shifted = curNodesQueue.shift();
      curNodes = shifted ? tempNodes.concat(shifted) : tempNodes;
    }
    if (handlerSets[1]) {
      handlerSets.sort((a, b) => {
        return a.score - b.score;
      });
    }
    return [handlerSets.map(({ handler, params }) => [handler, params])];
  }
};

// workers/api/node_modules/hono/dist/router/trie-router/router.js
var TrieRouter = class {
  name = "TrieRouter";
  #node = new Node2();
  add(method, path, handler) {
    for (const result of checkOptionalParameter(path) || [path]) {
      this.#node.insert(method, result, handler);
    }
  }
  match(method, path) {
    return this.#node.search(method, path);
  }
};

// workers/api/node_modules/hono/dist/hono.js
var Hono2 = class extends Hono {
  /**
   * Creates an instance of the Hono class.
   *
   * @param options - Optional configuration options for the Hono instance.
   */
  constructor(options = {}) {
    super(options);
    this.router = options.router ?? new SmartRouter({
      routers: [new RegExpRouter(), new TrieRouter()]
    });
  }
};

// workers/api/node_modules/hono/dist/middleware/cors/index.js
var cors = (options) => {
  const opts = {
    origin: "*",
    allowMethods: ["GET", "HEAD", "PUT", "POST", "DELETE", "PATCH", "QUERY"],
    allowHeaders: [],
    exposeHeaders: [],
    ...options
  };
  const exposeHeadersStr = opts.exposeHeaders?.length ? opts.exposeHeaders.join(",") : void 0;
  const allowHeadersStr = opts.allowHeaders?.length ? opts.allowHeaders.join(",") : void 0;
  const findAllowOrigin = ((optsOrigin) => {
    if (typeof optsOrigin === "string") {
      if (optsOrigin === "*") {
        return () => optsOrigin;
      } else {
        return (origin) => optsOrigin === origin ? origin : null;
      }
    } else if (typeof optsOrigin === "function") {
      return optsOrigin;
    } else {
      return (origin) => optsOrigin.includes(origin) ? origin : null;
    }
  })(opts.origin);
  const findAllowMethods = ((optsAllowMethods) => {
    if (typeof optsAllowMethods === "function") {
      return async (origin, c) => (await optsAllowMethods(origin, c)).join(",");
    } else if (Array.isArray(optsAllowMethods)) {
      const methodsStr = optsAllowMethods.join(",");
      return () => methodsStr;
    } else {
      return () => "";
    }
  })(opts.allowMethods);
  return async function cors2(c, next) {
    function set(key, value) {
      c.res.headers.set(key, value);
    }
    const allowOrigin = await findAllowOrigin(c.req.header("origin") || "", c);
    if (allowOrigin) {
      set("Access-Control-Allow-Origin", allowOrigin);
    }
    if (opts.credentials) {
      set("Access-Control-Allow-Credentials", "true");
    }
    if (exposeHeadersStr) {
      set("Access-Control-Expose-Headers", exposeHeadersStr);
    }
    if (c.req.method === "OPTIONS") {
      if (opts.origin !== "*") {
        c.res.headers.append("Vary", "Origin");
      }
      if (opts.maxAge != null) {
        set("Access-Control-Max-Age", opts.maxAge.toString());
      }
      const allowMethods = await findAllowMethods(c.req.header("origin") || "", c);
      if (allowMethods) {
        set("Access-Control-Allow-Methods", allowMethods);
      }
      let headersStr = allowHeadersStr;
      if (!headersStr) {
        const requestHeaders = c.req.header("Access-Control-Request-Headers");
        if (requestHeaders) {
          headersStr = requestHeaders.split(",").map((h) => h.trim()).join(",");
        }
      }
      if (headersStr) {
        set("Access-Control-Allow-Headers", headersStr);
        c.res.headers.append("Vary", "Access-Control-Request-Headers");
      }
      c.res.headers.delete("Content-Length");
      c.res.headers.delete("Content-Type");
      return new Response(null, {
        headers: c.res.headers,
        status: 204,
        statusText: "No Content"
      });
    }
    await next();
    if (opts.origin !== "*") {
      c.header("Vary", "Origin", { append: true });
    }
  };
};

// workers/api/node_modules/jose/dist/node/esm/runtime/base64url.js
import { Buffer as Buffer2 } from "node:buffer";

// workers/api/node_modules/jose/dist/node/esm/lib/buffer_utils.js
var encoder = new TextEncoder();
var decoder = new TextDecoder();
var MAX_INT32 = 2 ** 32;
function concat(...buffers) {
  const size = buffers.reduce((acc, { length }) => acc + length, 0);
  const buf = new Uint8Array(size);
  let i = 0;
  for (const buffer of buffers) {
    buf.set(buffer, i);
    i += buffer.length;
  }
  return buf;
}

// workers/api/node_modules/jose/dist/node/esm/runtime/base64url.js
function normalize(input) {
  let encoded = input;
  if (encoded instanceof Uint8Array) {
    encoded = decoder.decode(encoded);
  }
  return encoded;
}
var encode = (input) => Buffer2.from(input).toString("base64url");
var decode = (input) => new Uint8Array(Buffer2.from(normalize(input), "base64url"));

// workers/api/node_modules/jose/dist/node/esm/util/errors.js
var JOSEError = class extends Error {
  static code = "ERR_JOSE_GENERIC";
  code = "ERR_JOSE_GENERIC";
  constructor(message2, options) {
    super(message2, options);
    this.name = this.constructor.name;
    Error.captureStackTrace?.(this, this.constructor);
  }
};
var JWTClaimValidationFailed = class extends JOSEError {
  static code = "ERR_JWT_CLAIM_VALIDATION_FAILED";
  code = "ERR_JWT_CLAIM_VALIDATION_FAILED";
  claim;
  reason;
  payload;
  constructor(message2, payload, claim = "unspecified", reason = "unspecified") {
    super(message2, { cause: { claim, reason, payload } });
    this.claim = claim;
    this.reason = reason;
    this.payload = payload;
  }
};
var JWTExpired = class extends JOSEError {
  static code = "ERR_JWT_EXPIRED";
  code = "ERR_JWT_EXPIRED";
  claim;
  reason;
  payload;
  constructor(message2, payload, claim = "unspecified", reason = "unspecified") {
    super(message2, { cause: { claim, reason, payload } });
    this.claim = claim;
    this.reason = reason;
    this.payload = payload;
  }
};
var JOSEAlgNotAllowed = class extends JOSEError {
  static code = "ERR_JOSE_ALG_NOT_ALLOWED";
  code = "ERR_JOSE_ALG_NOT_ALLOWED";
};
var JOSENotSupported = class extends JOSEError {
  static code = "ERR_JOSE_NOT_SUPPORTED";
  code = "ERR_JOSE_NOT_SUPPORTED";
};
var JWSInvalid = class extends JOSEError {
  static code = "ERR_JWS_INVALID";
  code = "ERR_JWS_INVALID";
};
var JWTInvalid = class extends JOSEError {
  static code = "ERR_JWT_INVALID";
  code = "ERR_JWT_INVALID";
};
var JWSSignatureVerificationFailed = class extends JOSEError {
  static code = "ERR_JWS_SIGNATURE_VERIFICATION_FAILED";
  code = "ERR_JWS_SIGNATURE_VERIFICATION_FAILED";
  constructor(message2 = "signature verification failed", options) {
    super(message2, options);
  }
};

// workers/api/node_modules/jose/dist/node/esm/runtime/is_key_object.js
import * as util from "node:util";
var is_key_object_default = (obj) => util.types.isKeyObject(obj);

// workers/api/node_modules/jose/dist/node/esm/runtime/webcrypto.js
import * as crypto2 from "node:crypto";
import * as util2 from "node:util";
var webcrypto2 = crypto2.webcrypto;
var webcrypto_default = webcrypto2;
var isCryptoKey = (key) => util2.types.isCryptoKey(key);

// workers/api/node_modules/jose/dist/node/esm/lib/crypto_key.js
function unusable(name, prop = "algorithm.name") {
  return new TypeError(`CryptoKey does not support this operation, its ${prop} must be ${name}`);
}
function isAlgorithm(algorithm, name) {
  return algorithm.name === name;
}
function getHashLength(hash) {
  return parseInt(hash.name.slice(4), 10);
}
function getNamedCurve(alg) {
  switch (alg) {
    case "ES256":
      return "P-256";
    case "ES384":
      return "P-384";
    case "ES512":
      return "P-521";
    default:
      throw new Error("unreachable");
  }
}
function checkUsage(key, usages) {
  if (usages.length && !usages.some((expected) => key.usages.includes(expected))) {
    let msg = "CryptoKey does not support this operation, its usages must include ";
    if (usages.length > 2) {
      const last = usages.pop();
      msg += `one of ${usages.join(", ")}, or ${last}.`;
    } else if (usages.length === 2) {
      msg += `one of ${usages[0]} or ${usages[1]}.`;
    } else {
      msg += `${usages[0]}.`;
    }
    throw new TypeError(msg);
  }
}
function checkSigCryptoKey(key, alg, ...usages) {
  switch (alg) {
    case "HS256":
    case "HS384":
    case "HS512": {
      if (!isAlgorithm(key.algorithm, "HMAC"))
        throw unusable("HMAC");
      const expected = parseInt(alg.slice(2), 10);
      const actual = getHashLength(key.algorithm.hash);
      if (actual !== expected)
        throw unusable(`SHA-${expected}`, "algorithm.hash");
      break;
    }
    case "RS256":
    case "RS384":
    case "RS512": {
      if (!isAlgorithm(key.algorithm, "RSASSA-PKCS1-v1_5"))
        throw unusable("RSASSA-PKCS1-v1_5");
      const expected = parseInt(alg.slice(2), 10);
      const actual = getHashLength(key.algorithm.hash);
      if (actual !== expected)
        throw unusable(`SHA-${expected}`, "algorithm.hash");
      break;
    }
    case "PS256":
    case "PS384":
    case "PS512": {
      if (!isAlgorithm(key.algorithm, "RSA-PSS"))
        throw unusable("RSA-PSS");
      const expected = parseInt(alg.slice(2), 10);
      const actual = getHashLength(key.algorithm.hash);
      if (actual !== expected)
        throw unusable(`SHA-${expected}`, "algorithm.hash");
      break;
    }
    case "EdDSA": {
      if (key.algorithm.name !== "Ed25519" && key.algorithm.name !== "Ed448") {
        throw unusable("Ed25519 or Ed448");
      }
      break;
    }
    case "Ed25519": {
      if (!isAlgorithm(key.algorithm, "Ed25519"))
        throw unusable("Ed25519");
      break;
    }
    case "ES256":
    case "ES384":
    case "ES512": {
      if (!isAlgorithm(key.algorithm, "ECDSA"))
        throw unusable("ECDSA");
      const expected = getNamedCurve(alg);
      const actual = key.algorithm.namedCurve;
      if (actual !== expected)
        throw unusable(expected, "algorithm.namedCurve");
      break;
    }
    default:
      throw new TypeError("CryptoKey does not support this operation");
  }
  checkUsage(key, usages);
}

// workers/api/node_modules/jose/dist/node/esm/lib/invalid_key_input.js
function message(msg, actual, ...types4) {
  types4 = types4.filter(Boolean);
  if (types4.length > 2) {
    const last = types4.pop();
    msg += `one of type ${types4.join(", ")}, or ${last}.`;
  } else if (types4.length === 2) {
    msg += `one of type ${types4[0]} or ${types4[1]}.`;
  } else {
    msg += `of type ${types4[0]}.`;
  }
  if (actual == null) {
    msg += ` Received ${actual}`;
  } else if (typeof actual === "function" && actual.name) {
    msg += ` Received function ${actual.name}`;
  } else if (typeof actual === "object" && actual != null) {
    if (actual.constructor?.name) {
      msg += ` Received an instance of ${actual.constructor.name}`;
    }
  }
  return msg;
}
var invalid_key_input_default = (actual, ...types4) => {
  return message("Key must be ", actual, ...types4);
};
function withAlg(alg, actual, ...types4) {
  return message(`Key for the ${alg} algorithm must be `, actual, ...types4);
}

// workers/api/node_modules/jose/dist/node/esm/runtime/is_key_like.js
var is_key_like_default = (key) => is_key_object_default(key) || isCryptoKey(key);
var types3 = ["KeyObject"];
if (globalThis.CryptoKey || webcrypto_default?.CryptoKey) {
  types3.push("CryptoKey");
}

// workers/api/node_modules/jose/dist/node/esm/lib/is_disjoint.js
var isDisjoint = (...headers) => {
  const sources = headers.filter(Boolean);
  if (sources.length === 0 || sources.length === 1) {
    return true;
  }
  let acc;
  for (const header of sources) {
    const parameters = Object.keys(header);
    if (!acc || acc.size === 0) {
      acc = new Set(parameters);
      continue;
    }
    for (const parameter of parameters) {
      if (acc.has(parameter)) {
        return false;
      }
      acc.add(parameter);
    }
  }
  return true;
};
var is_disjoint_default = isDisjoint;

// workers/api/node_modules/jose/dist/node/esm/lib/is_object.js
function isObjectLike(value) {
  return typeof value === "object" && value !== null;
}
function isObject(input) {
  if (!isObjectLike(input) || Object.prototype.toString.call(input) !== "[object Object]") {
    return false;
  }
  if (Object.getPrototypeOf(input) === null) {
    return true;
  }
  let proto = input;
  while (Object.getPrototypeOf(proto) !== null) {
    proto = Object.getPrototypeOf(proto);
  }
  return Object.getPrototypeOf(input) === proto;
}

// workers/api/node_modules/jose/dist/node/esm/runtime/get_named_curve.js
import { KeyObject } from "node:crypto";

// workers/api/node_modules/jose/dist/node/esm/lib/is_jwk.js
function isJWK(key) {
  return isObject(key) && typeof key.kty === "string";
}
function isPrivateJWK(key) {
  return key.kty !== "oct" && typeof key.d === "string";
}
function isPublicJWK(key) {
  return key.kty !== "oct" && typeof key.d === "undefined";
}
function isSecretJWK(key) {
  return isJWK(key) && key.kty === "oct" && typeof key.k === "string";
}

// workers/api/node_modules/jose/dist/node/esm/runtime/get_named_curve.js
var namedCurveToJOSE = (namedCurve) => {
  switch (namedCurve) {
    case "prime256v1":
      return "P-256";
    case "secp384r1":
      return "P-384";
    case "secp521r1":
      return "P-521";
    case "secp256k1":
      return "secp256k1";
    default:
      throw new JOSENotSupported("Unsupported key curve for this operation");
  }
};
var getNamedCurve2 = (kee, raw2) => {
  let key;
  if (isCryptoKey(kee)) {
    key = KeyObject.from(kee);
  } else if (is_key_object_default(kee)) {
    key = kee;
  } else if (isJWK(kee)) {
    return kee.crv;
  } else {
    throw new TypeError(invalid_key_input_default(kee, ...types3));
  }
  if (key.type === "secret") {
    throw new TypeError('only "private" or "public" type keys can be used for this operation');
  }
  switch (key.asymmetricKeyType) {
    case "ed25519":
    case "ed448":
      return `Ed${key.asymmetricKeyType.slice(2)}`;
    case "x25519":
    case "x448":
      return `X${key.asymmetricKeyType.slice(1)}`;
    case "ec": {
      const namedCurve = key.asymmetricKeyDetails.namedCurve;
      if (raw2) {
        return namedCurve;
      }
      return namedCurveToJOSE(namedCurve);
    }
    default:
      throw new TypeError("Invalid asymmetric key type for this operation");
  }
};
var get_named_curve_default = getNamedCurve2;

// workers/api/node_modules/jose/dist/node/esm/runtime/check_key_length.js
import { KeyObject as KeyObject2 } from "node:crypto";
var check_key_length_default = (key, alg) => {
  let modulusLength;
  try {
    if (key instanceof KeyObject2) {
      modulusLength = key.asymmetricKeyDetails?.modulusLength;
    } else {
      modulusLength = Buffer.from(key.n, "base64url").byteLength << 3;
    }
  } catch {
  }
  if (typeof modulusLength !== "number" || modulusLength < 2048) {
    throw new TypeError(`${alg} requires key modulusLength to be 2048 bits or larger`);
  }
};

// workers/api/node_modules/jose/dist/node/esm/runtime/jwk_to_key.js
import { createPrivateKey, createPublicKey } from "node:crypto";
var parse = (key) => {
  if (key.d) {
    return createPrivateKey({ format: "jwk", key });
  }
  return createPublicKey({ format: "jwk", key });
};
var jwk_to_key_default = parse;

// workers/api/node_modules/jose/dist/node/esm/key/import.js
async function importJWK(jwk, alg) {
  if (!isObject(jwk)) {
    throw new TypeError("JWK must be an object");
  }
  alg ||= jwk.alg;
  switch (jwk.kty) {
    case "oct":
      if (typeof jwk.k !== "string" || !jwk.k) {
        throw new TypeError('missing "k" (Key Value) Parameter value');
      }
      return decode(jwk.k);
    case "RSA":
      if ("oth" in jwk && jwk.oth !== void 0) {
        throw new JOSENotSupported('RSA JWK "oth" (Other Primes Info) Parameter value is not supported');
      }
    case "EC":
    case "OKP":
      return jwk_to_key_default({ ...jwk, alg });
    default:
      throw new JOSENotSupported('Unsupported "kty" (Key Type) Parameter value');
  }
}

// workers/api/node_modules/jose/dist/node/esm/lib/check_key_type.js
var tag = (key) => key?.[Symbol.toStringTag];
var jwkMatchesOp = (alg, key, usage) => {
  if (key.use !== void 0 && key.use !== "sig") {
    throw new TypeError("Invalid key for this operation, when present its use must be sig");
  }
  if (key.key_ops !== void 0 && key.key_ops.includes?.(usage) !== true) {
    throw new TypeError(`Invalid key for this operation, when present its key_ops must include ${usage}`);
  }
  if (key.alg !== void 0 && key.alg !== alg) {
    throw new TypeError(`Invalid key for this operation, when present its alg must be ${alg}`);
  }
  return true;
};
var symmetricTypeCheck = (alg, key, usage, allowJwk) => {
  if (key instanceof Uint8Array)
    return;
  if (allowJwk && isJWK(key)) {
    if (isSecretJWK(key) && jwkMatchesOp(alg, key, usage))
      return;
    throw new TypeError(`JSON Web Key for symmetric algorithms must have JWK "kty" (Key Type) equal to "oct" and the JWK "k" (Key Value) present`);
  }
  if (!is_key_like_default(key)) {
    throw new TypeError(withAlg(alg, key, ...types3, "Uint8Array", allowJwk ? "JSON Web Key" : null));
  }
  if (key.type !== "secret") {
    throw new TypeError(`${tag(key)} instances for symmetric algorithms must be of type "secret"`);
  }
};
var asymmetricTypeCheck = (alg, key, usage, allowJwk) => {
  if (allowJwk && isJWK(key)) {
    switch (usage) {
      case "sign":
        if (isPrivateJWK(key) && jwkMatchesOp(alg, key, usage))
          return;
        throw new TypeError(`JSON Web Key for this operation be a private JWK`);
      case "verify":
        if (isPublicJWK(key) && jwkMatchesOp(alg, key, usage))
          return;
        throw new TypeError(`JSON Web Key for this operation be a public JWK`);
    }
  }
  if (!is_key_like_default(key)) {
    throw new TypeError(withAlg(alg, key, ...types3, allowJwk ? "JSON Web Key" : null));
  }
  if (key.type === "secret") {
    throw new TypeError(`${tag(key)} instances for asymmetric algorithms must not be of type "secret"`);
  }
  if (usage === "sign" && key.type === "public") {
    throw new TypeError(`${tag(key)} instances for asymmetric algorithm signing must be of type "private"`);
  }
  if (usage === "decrypt" && key.type === "public") {
    throw new TypeError(`${tag(key)} instances for asymmetric algorithm decryption must be of type "private"`);
  }
  if (key.algorithm && usage === "verify" && key.type === "private") {
    throw new TypeError(`${tag(key)} instances for asymmetric algorithm verifying must be of type "public"`);
  }
  if (key.algorithm && usage === "encrypt" && key.type === "private") {
    throw new TypeError(`${tag(key)} instances for asymmetric algorithm encryption must be of type "public"`);
  }
};
function checkKeyType(allowJwk, alg, key, usage) {
  const symmetric = alg.startsWith("HS") || alg === "dir" || alg.startsWith("PBES2") || /^A\d{3}(?:GCM)?KW$/.test(alg);
  if (symmetric) {
    symmetricTypeCheck(alg, key, usage, allowJwk);
  } else {
    asymmetricTypeCheck(alg, key, usage, allowJwk);
  }
}
var check_key_type_default = checkKeyType.bind(void 0, false);
var checkKeyTypeWithJwk = checkKeyType.bind(void 0, true);

// workers/api/node_modules/jose/dist/node/esm/lib/validate_crit.js
function validateCrit(Err, recognizedDefault, recognizedOption, protectedHeader, joseHeader) {
  if (joseHeader.crit !== void 0 && protectedHeader?.crit === void 0) {
    throw new Err('"crit" (Critical) Header Parameter MUST be integrity protected');
  }
  if (!protectedHeader || protectedHeader.crit === void 0) {
    return /* @__PURE__ */ new Set();
  }
  if (!Array.isArray(protectedHeader.crit) || protectedHeader.crit.length === 0 || protectedHeader.crit.some((input) => typeof input !== "string" || input.length === 0)) {
    throw new Err('"crit" (Critical) Header Parameter MUST be an array of non-empty strings when present');
  }
  let recognized;
  if (recognizedOption !== void 0) {
    recognized = new Map([...Object.entries(recognizedOption), ...recognizedDefault.entries()]);
  } else {
    recognized = recognizedDefault;
  }
  for (const parameter of protectedHeader.crit) {
    if (!recognized.has(parameter)) {
      throw new JOSENotSupported(`Extension Header Parameter "${parameter}" is not recognized`);
    }
    if (joseHeader[parameter] === void 0) {
      throw new Err(`Extension Header Parameter "${parameter}" is missing`);
    }
    if (recognized.get(parameter) && protectedHeader[parameter] === void 0) {
      throw new Err(`Extension Header Parameter "${parameter}" MUST be integrity protected`);
    }
  }
  return new Set(protectedHeader.crit);
}
var validate_crit_default = validateCrit;

// workers/api/node_modules/jose/dist/node/esm/lib/validate_algorithms.js
var validateAlgorithms = (option, algorithms) => {
  if (algorithms !== void 0 && (!Array.isArray(algorithms) || algorithms.some((s) => typeof s !== "string"))) {
    throw new TypeError(`"${option}" option must be an array of strings`);
  }
  if (!algorithms) {
    return void 0;
  }
  return new Set(algorithms);
};
var validate_algorithms_default = validateAlgorithms;

// workers/api/node_modules/jose/dist/node/esm/runtime/verify.js
import * as crypto4 from "node:crypto";
import { promisify as promisify2 } from "node:util";

// workers/api/node_modules/jose/dist/node/esm/runtime/dsa_digest.js
function dsaDigest(alg) {
  switch (alg) {
    case "PS256":
    case "RS256":
    case "ES256":
    case "ES256K":
      return "sha256";
    case "PS384":
    case "RS384":
    case "ES384":
      return "sha384";
    case "PS512":
    case "RS512":
    case "ES512":
      return "sha512";
    case "Ed25519":
    case "EdDSA":
      return void 0;
    default:
      throw new JOSENotSupported(`alg ${alg} is not supported either by JOSE or your javascript runtime`);
  }
}

// workers/api/node_modules/jose/dist/node/esm/runtime/node_key.js
import { constants, KeyObject as KeyObject3 } from "node:crypto";
var ecCurveAlgMap = /* @__PURE__ */ new Map([
  ["ES256", "P-256"],
  ["ES256K", "secp256k1"],
  ["ES384", "P-384"],
  ["ES512", "P-521"]
]);
function keyForCrypto(alg, key) {
  let asymmetricKeyType;
  let asymmetricKeyDetails;
  let isJWK2;
  if (key instanceof KeyObject3) {
    asymmetricKeyType = key.asymmetricKeyType;
    asymmetricKeyDetails = key.asymmetricKeyDetails;
  } else {
    isJWK2 = true;
    switch (key.kty) {
      case "RSA":
        asymmetricKeyType = "rsa";
        break;
      case "EC":
        asymmetricKeyType = "ec";
        break;
      case "OKP": {
        if (key.crv === "Ed25519") {
          asymmetricKeyType = "ed25519";
          break;
        }
        if (key.crv === "Ed448") {
          asymmetricKeyType = "ed448";
          break;
        }
        throw new TypeError("Invalid key for this operation, its crv must be Ed25519 or Ed448");
      }
      default:
        throw new TypeError("Invalid key for this operation, its kty must be RSA, OKP, or EC");
    }
  }
  let options;
  switch (alg) {
    case "Ed25519":
      if (asymmetricKeyType !== "ed25519") {
        throw new TypeError(`Invalid key for this operation, its asymmetricKeyType must be ed25519`);
      }
      break;
    case "EdDSA":
      if (!["ed25519", "ed448"].includes(asymmetricKeyType)) {
        throw new TypeError("Invalid key for this operation, its asymmetricKeyType must be ed25519 or ed448");
      }
      break;
    case "RS256":
    case "RS384":
    case "RS512":
      if (asymmetricKeyType !== "rsa") {
        throw new TypeError("Invalid key for this operation, its asymmetricKeyType must be rsa");
      }
      check_key_length_default(key, alg);
      break;
    case "PS256":
    case "PS384":
    case "PS512":
      if (asymmetricKeyType === "rsa-pss") {
        const { hashAlgorithm, mgf1HashAlgorithm, saltLength } = asymmetricKeyDetails;
        const length = parseInt(alg.slice(-3), 10);
        if (hashAlgorithm !== void 0 && (hashAlgorithm !== `sha${length}` || mgf1HashAlgorithm !== hashAlgorithm)) {
          throw new TypeError(`Invalid key for this operation, its RSA-PSS parameters do not meet the requirements of "alg" ${alg}`);
        }
        if (saltLength !== void 0 && saltLength > length >> 3) {
          throw new TypeError(`Invalid key for this operation, its RSA-PSS parameter saltLength does not meet the requirements of "alg" ${alg}`);
        }
      } else if (asymmetricKeyType !== "rsa") {
        throw new TypeError("Invalid key for this operation, its asymmetricKeyType must be rsa or rsa-pss");
      }
      check_key_length_default(key, alg);
      options = {
        padding: constants.RSA_PKCS1_PSS_PADDING,
        saltLength: constants.RSA_PSS_SALTLEN_DIGEST
      };
      break;
    case "ES256":
    case "ES256K":
    case "ES384":
    case "ES512": {
      if (asymmetricKeyType !== "ec") {
        throw new TypeError("Invalid key for this operation, its asymmetricKeyType must be ec");
      }
      const actual = get_named_curve_default(key);
      const expected = ecCurveAlgMap.get(alg);
      if (actual !== expected) {
        throw new TypeError(`Invalid key curve for the algorithm, its curve must be ${expected}, got ${actual}`);
      }
      options = { dsaEncoding: "ieee-p1363" };
      break;
    }
    default:
      throw new JOSENotSupported(`alg ${alg} is not supported either by JOSE or your javascript runtime`);
  }
  if (isJWK2) {
    return { format: "jwk", key, ...options };
  }
  return options ? { ...options, key } : key;
}

// workers/api/node_modules/jose/dist/node/esm/runtime/sign.js
import * as crypto3 from "node:crypto";
import { promisify } from "node:util";

// workers/api/node_modules/jose/dist/node/esm/runtime/hmac_digest.js
function hmacDigest(alg) {
  switch (alg) {
    case "HS256":
      return "sha256";
    case "HS384":
      return "sha384";
    case "HS512":
      return "sha512";
    default:
      throw new JOSENotSupported(`alg ${alg} is not supported either by JOSE or your javascript runtime`);
  }
}

// workers/api/node_modules/jose/dist/node/esm/runtime/get_sign_verify_key.js
import { KeyObject as KeyObject4, createSecretKey } from "node:crypto";
function getSignVerifyKey(alg, key, usage) {
  if (key instanceof Uint8Array) {
    if (!alg.startsWith("HS")) {
      throw new TypeError(invalid_key_input_default(key, ...types3));
    }
    return createSecretKey(key);
  }
  if (key instanceof KeyObject4) {
    return key;
  }
  if (isCryptoKey(key)) {
    checkSigCryptoKey(key, alg, usage);
    return KeyObject4.from(key);
  }
  if (isJWK(key)) {
    if (alg.startsWith("HS")) {
      return createSecretKey(Buffer.from(key.k, "base64url"));
    }
    return key;
  }
  throw new TypeError(invalid_key_input_default(key, ...types3, "Uint8Array", "JSON Web Key"));
}

// workers/api/node_modules/jose/dist/node/esm/runtime/sign.js
var oneShotSign = promisify(crypto3.sign);
var sign2 = async (alg, key, data) => {
  const k = getSignVerifyKey(alg, key, "sign");
  if (alg.startsWith("HS")) {
    const hmac = crypto3.createHmac(hmacDigest(alg), k);
    hmac.update(data);
    return hmac.digest();
  }
  return oneShotSign(dsaDigest(alg), data, keyForCrypto(alg, k));
};
var sign_default = sign2;

// workers/api/node_modules/jose/dist/node/esm/runtime/verify.js
var oneShotVerify = promisify2(crypto4.verify);
var verify2 = async (alg, key, signature, data) => {
  const k = getSignVerifyKey(alg, key, "verify");
  if (alg.startsWith("HS")) {
    const expected = await sign_default(alg, k, data);
    const actual = signature;
    try {
      return crypto4.timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  }
  const algorithm = dsaDigest(alg);
  const keyInput = keyForCrypto(alg, k);
  try {
    return await oneShotVerify(algorithm, data, keyInput, signature);
  } catch {
    return false;
  }
};
var verify_default = verify2;

// workers/api/node_modules/jose/dist/node/esm/jws/flattened/verify.js
async function flattenedVerify(jws, key, options) {
  if (!isObject(jws)) {
    throw new JWSInvalid("Flattened JWS must be an object");
  }
  if (jws.protected === void 0 && jws.header === void 0) {
    throw new JWSInvalid('Flattened JWS must have either of the "protected" or "header" members');
  }
  if (jws.protected !== void 0 && typeof jws.protected !== "string") {
    throw new JWSInvalid("JWS Protected Header incorrect type");
  }
  if (jws.payload === void 0) {
    throw new JWSInvalid("JWS Payload missing");
  }
  if (typeof jws.signature !== "string") {
    throw new JWSInvalid("JWS Signature missing or incorrect type");
  }
  if (jws.header !== void 0 && !isObject(jws.header)) {
    throw new JWSInvalid("JWS Unprotected Header incorrect type");
  }
  let parsedProt = {};
  if (jws.protected) {
    try {
      const protectedHeader = decode(jws.protected);
      parsedProt = JSON.parse(decoder.decode(protectedHeader));
    } catch {
      throw new JWSInvalid("JWS Protected Header is invalid");
    }
  }
  if (!is_disjoint_default(parsedProt, jws.header)) {
    throw new JWSInvalid("JWS Protected and JWS Unprotected Header Parameter names must be disjoint");
  }
  const joseHeader = {
    ...parsedProt,
    ...jws.header
  };
  const extensions = validate_crit_default(JWSInvalid, /* @__PURE__ */ new Map([["b64", true]]), options?.crit, parsedProt, joseHeader);
  let b64 = true;
  if (extensions.has("b64")) {
    b64 = parsedProt.b64;
    if (typeof b64 !== "boolean") {
      throw new JWSInvalid('The "b64" (base64url-encode payload) Header Parameter must be a boolean');
    }
  }
  const { alg } = joseHeader;
  if (typeof alg !== "string" || !alg) {
    throw new JWSInvalid('JWS "alg" (Algorithm) Header Parameter missing or invalid');
  }
  const algorithms = options && validate_algorithms_default("algorithms", options.algorithms);
  if (algorithms && !algorithms.has(alg)) {
    throw new JOSEAlgNotAllowed('"alg" (Algorithm) Header Parameter value not allowed');
  }
  if (b64) {
    if (typeof jws.payload !== "string") {
      throw new JWSInvalid("JWS Payload must be a string");
    }
  } else if (typeof jws.payload !== "string" && !(jws.payload instanceof Uint8Array)) {
    throw new JWSInvalid("JWS Payload must be a string or an Uint8Array instance");
  }
  let resolvedKey = false;
  if (typeof key === "function") {
    key = await key(parsedProt, jws);
    resolvedKey = true;
    checkKeyTypeWithJwk(alg, key, "verify");
    if (isJWK(key)) {
      key = await importJWK(key, alg);
    }
  } else {
    checkKeyTypeWithJwk(alg, key, "verify");
  }
  const data = concat(encoder.encode(jws.protected ?? ""), encoder.encode("."), typeof jws.payload === "string" ? encoder.encode(jws.payload) : jws.payload);
  let signature;
  try {
    signature = decode(jws.signature);
  } catch {
    throw new JWSInvalid("Failed to base64url decode the signature");
  }
  const verified = await verify_default(alg, key, signature, data);
  if (!verified) {
    throw new JWSSignatureVerificationFailed();
  }
  let payload;
  if (b64) {
    try {
      payload = decode(jws.payload);
    } catch {
      throw new JWSInvalid("Failed to base64url decode the payload");
    }
  } else if (typeof jws.payload === "string") {
    payload = encoder.encode(jws.payload);
  } else {
    payload = jws.payload;
  }
  const result = { payload };
  if (jws.protected !== void 0) {
    result.protectedHeader = parsedProt;
  }
  if (jws.header !== void 0) {
    result.unprotectedHeader = jws.header;
  }
  if (resolvedKey) {
    return { ...result, key };
  }
  return result;
}

// workers/api/node_modules/jose/dist/node/esm/jws/compact/verify.js
async function compactVerify(jws, key, options) {
  if (jws instanceof Uint8Array) {
    jws = decoder.decode(jws);
  }
  if (typeof jws !== "string") {
    throw new JWSInvalid("Compact JWS must be a string or Uint8Array");
  }
  const { 0: protectedHeader, 1: payload, 2: signature, length } = jws.split(".");
  if (length !== 3) {
    throw new JWSInvalid("Invalid Compact JWS");
  }
  const verified = await flattenedVerify({ payload, protected: protectedHeader, signature }, key, options);
  const result = { payload: verified.payload, protectedHeader: verified.protectedHeader };
  if (typeof key === "function") {
    return { ...result, key: verified.key };
  }
  return result;
}

// workers/api/node_modules/jose/dist/node/esm/lib/epoch.js
var epoch_default = (date) => Math.floor(date.getTime() / 1e3);

// workers/api/node_modules/jose/dist/node/esm/lib/secs.js
var minute = 60;
var hour = minute * 60;
var day = hour * 24;
var week = day * 7;
var year = day * 365.25;
var REGEX = /^(\+|\-)? ?(\d+|\d+\.\d+) ?(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)(?: (ago|from now))?$/i;
var secs_default = (str) => {
  const matched = REGEX.exec(str);
  if (!matched || matched[4] && matched[1]) {
    throw new TypeError("Invalid time period format");
  }
  const value = parseFloat(matched[2]);
  const unit = matched[3].toLowerCase();
  let numericDate;
  switch (unit) {
    case "sec":
    case "secs":
    case "second":
    case "seconds":
    case "s":
      numericDate = Math.round(value);
      break;
    case "minute":
    case "minutes":
    case "min":
    case "mins":
    case "m":
      numericDate = Math.round(value * minute);
      break;
    case "hour":
    case "hours":
    case "hr":
    case "hrs":
    case "h":
      numericDate = Math.round(value * hour);
      break;
    case "day":
    case "days":
    case "d":
      numericDate = Math.round(value * day);
      break;
    case "week":
    case "weeks":
    case "w":
      numericDate = Math.round(value * week);
      break;
    default:
      numericDate = Math.round(value * year);
      break;
  }
  if (matched[1] === "-" || matched[4] === "ago") {
    return -numericDate;
  }
  return numericDate;
};

// workers/api/node_modules/jose/dist/node/esm/lib/jwt_claims_set.js
var normalizeTyp = (value) => value.toLowerCase().replace(/^application\//, "");
var checkAudiencePresence = (audPayload, audOption) => {
  if (typeof audPayload === "string") {
    return audOption.includes(audPayload);
  }
  if (Array.isArray(audPayload)) {
    return audOption.some(Set.prototype.has.bind(new Set(audPayload)));
  }
  return false;
};
var jwt_claims_set_default = (protectedHeader, encodedPayload, options = {}) => {
  let payload;
  try {
    payload = JSON.parse(decoder.decode(encodedPayload));
  } catch {
  }
  if (!isObject(payload)) {
    throw new JWTInvalid("JWT Claims Set must be a top-level JSON object");
  }
  const { typ } = options;
  if (typ && (typeof protectedHeader.typ !== "string" || normalizeTyp(protectedHeader.typ) !== normalizeTyp(typ))) {
    throw new JWTClaimValidationFailed('unexpected "typ" JWT header value', payload, "typ", "check_failed");
  }
  const { requiredClaims = [], issuer, subject, audience, maxTokenAge } = options;
  const presenceCheck = [...requiredClaims];
  if (maxTokenAge !== void 0)
    presenceCheck.push("iat");
  if (audience !== void 0)
    presenceCheck.push("aud");
  if (subject !== void 0)
    presenceCheck.push("sub");
  if (issuer !== void 0)
    presenceCheck.push("iss");
  for (const claim of new Set(presenceCheck.reverse())) {
    if (!(claim in payload)) {
      throw new JWTClaimValidationFailed(`missing required "${claim}" claim`, payload, claim, "missing");
    }
  }
  if (issuer && !(Array.isArray(issuer) ? issuer : [issuer]).includes(payload.iss)) {
    throw new JWTClaimValidationFailed('unexpected "iss" claim value', payload, "iss", "check_failed");
  }
  if (subject && payload.sub !== subject) {
    throw new JWTClaimValidationFailed('unexpected "sub" claim value', payload, "sub", "check_failed");
  }
  if (audience && !checkAudiencePresence(payload.aud, typeof audience === "string" ? [audience] : audience)) {
    throw new JWTClaimValidationFailed('unexpected "aud" claim value', payload, "aud", "check_failed");
  }
  let tolerance;
  switch (typeof options.clockTolerance) {
    case "string":
      tolerance = secs_default(options.clockTolerance);
      break;
    case "number":
      tolerance = options.clockTolerance;
      break;
    case "undefined":
      tolerance = 0;
      break;
    default:
      throw new TypeError("Invalid clockTolerance option type");
  }
  const { currentDate } = options;
  const now = epoch_default(currentDate || /* @__PURE__ */ new Date());
  if ((payload.iat !== void 0 || maxTokenAge) && typeof payload.iat !== "number") {
    throw new JWTClaimValidationFailed('"iat" claim must be a number', payload, "iat", "invalid");
  }
  if (payload.nbf !== void 0) {
    if (typeof payload.nbf !== "number") {
      throw new JWTClaimValidationFailed('"nbf" claim must be a number', payload, "nbf", "invalid");
    }
    if (payload.nbf > now + tolerance) {
      throw new JWTClaimValidationFailed('"nbf" claim timestamp check failed', payload, "nbf", "check_failed");
    }
  }
  if (payload.exp !== void 0) {
    if (typeof payload.exp !== "number") {
      throw new JWTClaimValidationFailed('"exp" claim must be a number', payload, "exp", "invalid");
    }
    if (payload.exp <= now - tolerance) {
      throw new JWTExpired('"exp" claim timestamp check failed', payload, "exp", "check_failed");
    }
  }
  if (maxTokenAge) {
    const age = now - payload.iat;
    const max = typeof maxTokenAge === "number" ? maxTokenAge : secs_default(maxTokenAge);
    if (age - tolerance > max) {
      throw new JWTExpired('"iat" claim timestamp check failed (too far in the past)', payload, "iat", "check_failed");
    }
    if (age < 0 - tolerance) {
      throw new JWTClaimValidationFailed('"iat" claim timestamp check failed (it should be in the past)', payload, "iat", "check_failed");
    }
  }
  return payload;
};

// workers/api/node_modules/jose/dist/node/esm/jwt/verify.js
async function jwtVerify(jwt, key, options) {
  const verified = await compactVerify(jwt, key, options);
  if (verified.protectedHeader.crit?.includes("b64") && verified.protectedHeader.b64 === false) {
    throw new JWTInvalid("JWTs MUST NOT use unencoded payload");
  }
  const payload = jwt_claims_set_default(verified.protectedHeader, verified.payload, options);
  const result = { payload, protectedHeader: verified.protectedHeader };
  if (typeof key === "function") {
    return { ...result, key: verified.key };
  }
  return result;
}

// workers/api/node_modules/jose/dist/node/esm/jws/flattened/sign.js
var FlattenedSign = class {
  _payload;
  _protectedHeader;
  _unprotectedHeader;
  constructor(payload) {
    if (!(payload instanceof Uint8Array)) {
      throw new TypeError("payload must be an instance of Uint8Array");
    }
    this._payload = payload;
  }
  setProtectedHeader(protectedHeader) {
    if (this._protectedHeader) {
      throw new TypeError("setProtectedHeader can only be called once");
    }
    this._protectedHeader = protectedHeader;
    return this;
  }
  setUnprotectedHeader(unprotectedHeader) {
    if (this._unprotectedHeader) {
      throw new TypeError("setUnprotectedHeader can only be called once");
    }
    this._unprotectedHeader = unprotectedHeader;
    return this;
  }
  async sign(key, options) {
    if (!this._protectedHeader && !this._unprotectedHeader) {
      throw new JWSInvalid("either setProtectedHeader or setUnprotectedHeader must be called before #sign()");
    }
    if (!is_disjoint_default(this._protectedHeader, this._unprotectedHeader)) {
      throw new JWSInvalid("JWS Protected and JWS Unprotected Header Parameter names must be disjoint");
    }
    const joseHeader = {
      ...this._protectedHeader,
      ...this._unprotectedHeader
    };
    const extensions = validate_crit_default(JWSInvalid, /* @__PURE__ */ new Map([["b64", true]]), options?.crit, this._protectedHeader, joseHeader);
    let b64 = true;
    if (extensions.has("b64")) {
      b64 = this._protectedHeader.b64;
      if (typeof b64 !== "boolean") {
        throw new JWSInvalid('The "b64" (base64url-encode payload) Header Parameter must be a boolean');
      }
    }
    const { alg } = joseHeader;
    if (typeof alg !== "string" || !alg) {
      throw new JWSInvalid('JWS "alg" (Algorithm) Header Parameter missing or invalid');
    }
    checkKeyTypeWithJwk(alg, key, "sign");
    let payload = this._payload;
    if (b64) {
      payload = encoder.encode(encode(payload));
    }
    let protectedHeader;
    if (this._protectedHeader) {
      protectedHeader = encoder.encode(encode(JSON.stringify(this._protectedHeader)));
    } else {
      protectedHeader = encoder.encode("");
    }
    const data = concat(protectedHeader, encoder.encode("."), payload);
    const signature = await sign_default(alg, key, data);
    const jws = {
      signature: encode(signature),
      payload: ""
    };
    if (b64) {
      jws.payload = decoder.decode(payload);
    }
    if (this._unprotectedHeader) {
      jws.header = this._unprotectedHeader;
    }
    if (this._protectedHeader) {
      jws.protected = decoder.decode(protectedHeader);
    }
    return jws;
  }
};

// workers/api/node_modules/jose/dist/node/esm/jws/compact/sign.js
var CompactSign = class {
  _flattened;
  constructor(payload) {
    this._flattened = new FlattenedSign(payload);
  }
  setProtectedHeader(protectedHeader) {
    this._flattened.setProtectedHeader(protectedHeader);
    return this;
  }
  async sign(key, options) {
    const jws = await this._flattened.sign(key, options);
    if (jws.payload === void 0) {
      throw new TypeError("use the flattened module for creating JWS with b64: false");
    }
    return `${jws.protected}.${jws.payload}.${jws.signature}`;
  }
};

// workers/api/node_modules/jose/dist/node/esm/jwt/produce.js
function validateInput(label2, input) {
  if (!Number.isFinite(input)) {
    throw new TypeError(`Invalid ${label2} input`);
  }
  return input;
}
var ProduceJWT = class {
  _payload;
  constructor(payload = {}) {
    if (!isObject(payload)) {
      throw new TypeError("JWT Claims Set MUST be an object");
    }
    this._payload = payload;
  }
  setIssuer(issuer) {
    this._payload = { ...this._payload, iss: issuer };
    return this;
  }
  setSubject(subject) {
    this._payload = { ...this._payload, sub: subject };
    return this;
  }
  setAudience(audience) {
    this._payload = { ...this._payload, aud: audience };
    return this;
  }
  setJti(jwtId) {
    this._payload = { ...this._payload, jti: jwtId };
    return this;
  }
  setNotBefore(input) {
    if (typeof input === "number") {
      this._payload = { ...this._payload, nbf: validateInput("setNotBefore", input) };
    } else if (input instanceof Date) {
      this._payload = { ...this._payload, nbf: validateInput("setNotBefore", epoch_default(input)) };
    } else {
      this._payload = { ...this._payload, nbf: epoch_default(/* @__PURE__ */ new Date()) + secs_default(input) };
    }
    return this;
  }
  setExpirationTime(input) {
    if (typeof input === "number") {
      this._payload = { ...this._payload, exp: validateInput("setExpirationTime", input) };
    } else if (input instanceof Date) {
      this._payload = { ...this._payload, exp: validateInput("setExpirationTime", epoch_default(input)) };
    } else {
      this._payload = { ...this._payload, exp: epoch_default(/* @__PURE__ */ new Date()) + secs_default(input) };
    }
    return this;
  }
  setIssuedAt(input) {
    if (typeof input === "undefined") {
      this._payload = { ...this._payload, iat: epoch_default(/* @__PURE__ */ new Date()) };
    } else if (input instanceof Date) {
      this._payload = { ...this._payload, iat: validateInput("setIssuedAt", epoch_default(input)) };
    } else if (typeof input === "string") {
      this._payload = {
        ...this._payload,
        iat: validateInput("setIssuedAt", epoch_default(/* @__PURE__ */ new Date()) + secs_default(input))
      };
    } else {
      this._payload = { ...this._payload, iat: validateInput("setIssuedAt", input) };
    }
    return this;
  }
};

// workers/api/node_modules/jose/dist/node/esm/jwt/sign.js
var SignJWT = class extends ProduceJWT {
  _protectedHeader;
  setProtectedHeader(protectedHeader) {
    this._protectedHeader = protectedHeader;
    return this;
  }
  async sign(key, options) {
    const sig = new CompactSign(encoder.encode(JSON.stringify(this._payload)));
    sig.setProtectedHeader(this._protectedHeader);
    if (Array.isArray(this._protectedHeader?.crit) && this._protectedHeader.crit.includes("b64") && this._protectedHeader.b64 === false) {
      throw new JWTInvalid("JWTs MUST NOT use unencoded payload");
    }
    return sig.sign(key, options);
  }
};

// workers/api/src/routes/auth.ts
var auth = new Hono2();
async function createToken(payload, secret, expiresIn) {
  const encoder2 = new TextEncoder();
  const secretKey = encoder2.encode(secret);
  const jwt = await new SignJWT(payload).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(expiresIn).sign(secretKey);
  return jwt;
}
async function verifyToken(token, secret) {
  try {
    const encoder2 = new TextEncoder();
    const secretKey = encoder2.encode(secret);
    const { payload } = await jwtVerify(token, secretKey);
    return payload;
  } catch {
    return null;
  }
}
async function hashPassword(password) {
  const encoder2 = new TextEncoder();
  const data = encoder2.encode(password);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
auth.get("/discord/url", async (c) => {
  const guildId = c.req.query("guild_id");
  const state = guildId ? `guild:${guildId}` : "none";
  const params = new URLSearchParams({
    client_id: c.env.DISCORD_CLIENT_ID,
    redirect_uri: `${c.env.FRONTEND_URL}/auth/callback`,
    // Discord redirects to frontend
    response_type: "code",
    scope: "identify guilds email",
    state
  });
  const url = `${c.env.DISCORD_API_ENDPOINT}/oauth2/authorize?${params}`;
  return c.json({ url });
});
auth.post("/discord/callback", async (c) => {
  const { code, guild_id } = await c.req.json();
  if (!code) {
    return c.json({ error: "Missing code" }, 400);
  }
  try {
    const tokenResponse = await fetch(`${c.env.DISCORD_API_ENDPOINT}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: c.env.DISCORD_CLIENT_ID,
        client_secret: c.env.DISCORD_CLIENT_SECRET,
        grant_type: "authorization_code",
        code,
        redirect_uri: `${c.env.FRONTEND_URL}/auth/callback`
      })
    });
    if (!tokenResponse.ok) {
      return c.json({ error: "Failed to exchange code" }, 400);
    }
    const tokenData = await tokenResponse.json();
    const userResponse = await fetch(`${c.env.DISCORD_API_ENDPOINT}/users/@me`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    if (!userResponse.ok) {
      return c.json({ error: "Failed to get user info" }, 400);
    }
    const userData = await userResponse.json();
    const discordId = userData.id;
    const profile = {
      username: userData.username || null,
      global_name: userData.global_name || null,
      avatar: userData.avatar ? `https://cdn.discordapp.com/avatars/${discordId}/${userData.avatar}.png?size=128` : null
    };
    const guildsResponse = await fetch(`${c.env.DISCORD_API_ENDPOINT}/users/@me/guilds`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    if (!guildsResponse.ok) {
      return c.json({ error: "Failed to get guilds" }, 400);
    }
    const userGuilds = await guildsResponse.json();
    let targetGuildId;
    if (guild_id) {
      const userGuildIds = userGuilds.map((g) => g.id);
      if (!userGuildIds.includes(guild_id)) {
        return c.json({ error: "You are not a member of this guild" }, 403);
      }
      targetGuildId = guild_id;
    } else {
      const registeredGuilds = await c.env.DB.prepare(
        "SELECT guild_id FROM guilds WHERE is_active = 1"
      ).all();
      const registeredGuildIds = registeredGuilds.results.map((g) => g.guild_id);
      const userGuildIds = userGuilds.map((g) => g.id);
      const commonGuilds = userGuildIds.filter((id) => registeredGuildIds.includes(id));
      if (commonGuilds.length === 0) {
        const strangerPayload = {
          user_type: "discord",
          discord_id: discordId,
          guild_id: null,
          role: "stranger",
          ...profile
        };
        const accessToken2 = await createToken(strangerPayload, c.env.SECRET_KEY, "1h");
        const refreshToken2 = await createToken(strangerPayload, c.env.SECRET_KEY, "7d");
        return c.json({ access_token: accessToken2, refresh_token: refreshToken2 });
      }
      targetGuildId = commonGuilds[0];
    }
    const permission = await c.env.DB.prepare(
      "SELECT role FROM permissions WHERE discord_id = ? AND guild_id = ?"
    ).bind(discordId, targetGuildId).first();
    const role = permission?.role || "user";
    const discordPayload = {
      user_type: "discord",
      discord_id: discordId,
      guild_id: targetGuildId,
      role,
      ...profile
    };
    const accessToken = await createToken(discordPayload, c.env.SECRET_KEY, "1h");
    const refreshToken = await createToken(discordPayload, c.env.SECRET_KEY, "7d");
    return c.json({
      access_token: accessToken,
      refresh_token: refreshToken
    });
  } catch (error) {
    console.error("OAuth callback error:", error);
    return c.json({ error: "Internal server error" }, 500);
  }
});
auth.post("/owner/login", async (c) => {
  const { email, password } = await c.req.json();
  let owner = await c.env.DB.prepare(
    "SELECT * FROM owner_account WHERE id = 1"
  ).first();
  if (!owner) {
    const passwordHash2 = await hashPassword(c.env.OWNER_PASSWORD);
    await c.env.DB.prepare(
      "INSERT INTO owner_account (id, email, password_hash) VALUES (1, ?, ?)"
    ).bind(c.env.OWNER_EMAIL, passwordHash2).run();
    owner = { email: c.env.OWNER_EMAIL, password_hash: passwordHash2 };
  }
  if (owner.email !== email) {
    return c.json({ error: "Incorrect email or password" }, 401);
  }
  const passwordHash = await hashPassword(password);
  if (owner.password_hash !== passwordHash) {
    return c.json({ error: "Incorrect email or password" }, 401);
  }
  await c.env.DB.prepare(
    "UPDATE owner_account SET last_login = CURRENT_TIMESTAMP WHERE id = 1"
  ).run();
  const accessToken = await createToken(
    { user_type: "owner", email: owner.email, role: "owner" },
    c.env.SECRET_KEY,
    "1h"
  );
  const refreshToken = await createToken(
    { user_type: "owner", email: owner.email, role: "owner" },
    c.env.SECRET_KEY,
    "7d"
  );
  return c.json({
    access_token: accessToken,
    refresh_token: refreshToken
  });
});
auth.post("/refresh", async (c) => {
  const { refresh_token } = await c.req.json();
  const payload = await verifyToken(refresh_token, c.env.SECRET_KEY);
  if (!payload) {
    return c.json({ error: "Invalid or expired refresh token" }, 401);
  }
  const userType = payload.user_type;
  let accessToken;
  let newRefreshToken;
  if (userType === "owner") {
    accessToken = await createToken(
      { user_type: "owner", email: payload.email, role: "owner" },
      c.env.SECRET_KEY,
      "1h"
    );
    newRefreshToken = await createToken(
      { user_type: "owner", email: payload.email, role: "owner" },
      c.env.SECRET_KEY,
      "7d"
    );
  } else if (userType === "discord") {
    let guildId = payload.guild_id;
    if (guildId) {
      const activeGuild = await c.env.DB.prepare(
        "SELECT 1 FROM guilds WHERE guild_id = ? AND is_active = 1"
      ).bind(guildId).first();
      if (!activeGuild) {
        const fallback = await c.env.DB.prepare(
          `SELECT p.guild_id FROM permissions p
           JOIN guilds g ON g.guild_id = p.guild_id
           WHERE p.discord_id = ? AND g.is_active = 1
           ORDER BY g.joined_at ASC LIMIT 1`
        ).bind(payload.discord_id).first();
        guildId = fallback?.guild_id || null;
      }
    }
    const profile = {
      username: payload.username || null,
      global_name: payload.global_name || null,
      avatar: payload.avatar || null
    };
    if (!guildId) {
      const strangerPayload = {
        user_type: "discord",
        discord_id: payload.discord_id,
        guild_id: null,
        role: "stranger",
        ...profile
      };
      accessToken = await createToken(strangerPayload, c.env.SECRET_KEY, "1h");
      newRefreshToken = await createToken(strangerPayload, c.env.SECRET_KEY, "7d");
    } else {
      const permission = await c.env.DB.prepare(
        "SELECT role FROM permissions WHERE discord_id = ? AND guild_id = ?"
      ).bind(payload.discord_id, guildId).first();
      const role = permission?.role || "user";
      const discordPayload = {
        user_type: "discord",
        discord_id: payload.discord_id,
        guild_id: guildId,
        role,
        ...profile
      };
      accessToken = await createToken(discordPayload, c.env.SECRET_KEY, "1h");
      newRefreshToken = await createToken(discordPayload, c.env.SECRET_KEY, "7d");
    }
  } else {
    return c.json({ error: "Invalid token payload" }, 400);
  }
  return c.json({
    access_token: accessToken,
    refresh_token: newRefreshToken
  });
});
auth.post("/switch", async (c) => {
  const authHeader = c.req.header("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return c.json({ error: "Missing authorization" }, 401);
  }
  const payload = await verifyToken(authHeader.substring(7), c.env.SECRET_KEY);
  if (!payload || payload.user_type !== "discord") {
    return c.json({ error: "Invalid token" }, 401);
  }
  const { guild_id } = await c.req.json();
  if (!guild_id) {
    return c.json({ error: "Missing guild_id" }, 400);
  }
  const discordId = payload.discord_id;
  let isMember = false;
  const member = await c.env.DB.prepare(
    "SELECT 1 FROM users WHERE discord_id = ? AND guild_id = ? UNION SELECT 1 FROM permissions WHERE discord_id = ? AND guild_id = ? LIMIT 1"
  ).bind(discordId, guild_id, discordId, guild_id).first();
  if (member) {
    isMember = true;
  } else if (c.env.DISCORD_BOT_TOKEN) {
    try {
      const mresp = await fetch(
        `${c.env.DISCORD_API_ENDPOINT}/guilds/${guild_id}/members/${discordId}`,
        { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
      );
      isMember = mresp.ok;
    } catch {
      isMember = false;
    }
  }
  if (!isMember) {
    return c.json({ error: "You are not a member of this guild" }, 403);
  }
  const permission = await c.env.DB.prepare(
    "SELECT role FROM permissions WHERE discord_id = ? AND guild_id = ?"
  ).bind(discordId, guild_id).first();
  const role = permission?.role || "user";
  const discordPayload = {
    user_type: "discord",
    discord_id: discordId,
    guild_id,
    role,
    username: payload.username || null,
    global_name: payload.global_name || null,
    avatar: payload.avatar || null
  };
  const accessToken = await createToken(discordPayload, c.env.SECRET_KEY, "1h");
  const refreshToken = await createToken(discordPayload, c.env.SECRET_KEY, "7d");
  return c.json({ access_token: accessToken, refresh_token: refreshToken });
});
auth.get("/family-status", async (c) => {
  const authHeader = c.req.header("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return c.json({ error: "Missing authorization" }, 401);
  const payload = await verifyToken(authHeader.substring(7), c.env.SECRET_KEY);
  if (!payload || payload.user_type !== "discord" || !payload.discord_id) {
    return c.json({ error: "Invalid token" }, 401);
  }
  const discordId = String(payload.discord_id);
  const active = await c.env.DB.prepare(
    "SELECT guild_id FROM guilds WHERE is_active = 1 ORDER BY joined_at ASC"
  ).all();
  const settingsRows = await c.env.DB.prepare(
    "SELECT guild_id, setting_value FROM guild_settings WHERE setting_key IN ('family_member_role_ids','first_rank_role_ids')"
  ).all();
  const rankRows = await c.env.DB.prepare(
    "SELECT guild_id, role_id FROM ranks WHERE sort_order = 1"
  ).all();
  const showcaseRows = await c.env.DB.prepare(
    "SELECT guild_id, title, invite_url FROM showcase_servers WHERE is_active = 1 ORDER BY sort_order ASC, id ASC"
  ).all();
  const guilds2 = [];
  let inFamily = false;
  for (const g of active.results) {
    const roleIds = /* @__PURE__ */ new Set();
    for (const r of settingsRows.results) {
      if (r.guild_id !== g.guild_id) continue;
      String(r.setting_value || "").split(",").map((id) => id.trim()).filter(Boolean).forEach((id) => roleIds.add(id));
    }
    const rank = rankRows.results.find((r) => r.guild_id === g.guild_id);
    if (rank) roleIds.add(String(rank.role_id));
    const invites = showcaseRows.results.filter((s) => s.guild_id === g.guild_id);
    let member = false;
    let hasFamilyRole = false;
    let name = g.guild_id;
    let iconUrl = null;
    if (c.env.DISCORD_BOT_TOKEN) {
      try {
        const headers = { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` };
        const memberResp = await fetch(
          `${c.env.DISCORD_API_ENDPOINT}/guilds/${g.guild_id}/members/${discordId}`,
          { headers }
        );
        member = memberResp.ok;
        if (member) {
          const m = await memberResp.json();
          hasFamilyRole = (m.roles || []).some((r) => roleIds.has(String(r)));
          if (hasFamilyRole) inFamily = true;
        }
        const guildResp = await fetch(`${c.env.DISCORD_API_ENDPOINT}/guilds/${g.guild_id}`, { headers });
        if (guildResp.ok) {
          const gd = await guildResp.json();
          name = gd.name || name;
          iconUrl = gd.icon ? `https://cdn.discordapp.com/icons/${g.guild_id}/${gd.icon}.png?size=64` : null;
        }
      } catch {
      }
    }
    guilds2.push({
      id: g.guild_id,
      name,
      icon_url: iconUrl,
      member,
      has_family_role: hasFamilyRole,
      invite_url: invites[0]?.invite_url || null,
      invite_title: invites[0]?.title || null
    });
  }
  return c.json({
    in_family: inFamily,
    guild_id: payload.guild_id || null,
    guilds: guilds2
  });
});
auth.get("/me", async (c) => {
  const authHeader = c.req.header("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return c.json({ error: "Missing authorization" }, 401);
  }
  const token = authHeader.substring(7);
  const payload = await verifyToken(token, c.env.SECRET_KEY);
  if (!payload) {
    return c.json({ error: "Invalid token" }, 401);
  }
  return c.json(payload);
});
var authRoutes = auth;

// workers/api/src/routes/_auth.ts
async function getAuth(c, env) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.substring(7);
  if (env.SYNC_SECRET && token === env.SYNC_SECRET) {
    return { role: "bot", isBot: true };
  }
  const payload = await verifyToken(token, env.SECRET_KEY);
  if (!payload) return null;
  if (payload.role === "stranger") return null;
  return {
    role: payload.role,
    guild_id: payload.guild_id,
    discord_id: payload.discord_id,
    user_type: payload.user_type,
    isBot: false
  };
}
async function requireAuth(c, env, guildId) {
  const caller3 = await getAuth(c, env);
  if (!caller3) return null;
  if (caller3.isBot) return caller3;
  if (caller3.role === "owner" || caller3.user_type === "owner") return caller3;
  if (guildId && caller3.guild_id !== guildId) return null;
  return caller3;
}

// workers/api/src/routes/_log.ts
var MANAGE_ROLE_KEY = "bonus_manage_role_ids";
var LOG_CHANNEL_KEYS = {
  bonus: "bonus_action_log_channel_id",
  contract: "contract_action_log_channel_id",
  contract_delete: "contract_delete_log_channel_id",
  promotion: "promotion_action_log_channel_id"
};
var LEGACY_LOG_CHANNEL_KEY = "action_log_channel_id";
var LOG_CHANNEL_SETTING_KEYS = Object.values(LOG_CHANNEL_KEYS);
async function getSetting(env, guildId, key) {
  try {
    const row = await env.DB.prepare(
      "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = ?"
    ).bind(guildId, key).first();
    return String(row?.setting_value || "");
  } catch {
    return "";
  }
}
function parseIds(value) {
  return String(value || "").split(",").map((s) => s.trim()).filter(Boolean);
}
async function memberHasAnyRole(env, guildId, discordId, ids) {
  if (!ids.length || !discordId || !env.DISCORD_BOT_TOKEN) return false;
  try {
    const r = await fetch(`${env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${discordId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }
    });
    if (!r.ok) return false;
    const m = await r.json();
    return (m.roles || []).some((role) => ids.includes(role));
  } catch {
    return false;
  }
}
async function hasManageRole(env, who, guildId) {
  if (!who || who.guild_id !== guildId || !who.discord_id) return false;
  return memberHasAnyRole(env, guildId, who.discord_id, parseIds(await getSetting(env, guildId, MANAGE_ROLE_KEY)));
}
async function canManageBonuses(env, who, guildId) {
  if (!who) return false;
  if (who.role === "owner" || who.role === "bot" || who.role === "admin") return true;
  return hasManageRole(env, who, guildId);
}
async function canDeleteContracts(env, who, guildId) {
  if (!who) return false;
  if (who.role === "owner" || who.role === "bot") return true;
  return hasManageRole(env, who, guildId);
}
function actorLabel(who) {
  if (!who) return "system";
  if (who.discord_id) return `<@${who.discord_id}> (${who.discord_id})`;
  return who.role;
}
function clip(value, max = 1e3) {
  const s = String(value ?? "");
  return s.length > max ? `${s.slice(0, max - 1)}\u2026` : s;
}
async function writeActionLog(env, guildId, entry) {
  try {
    await env.DB.prepare(
      `INSERT INTO action_logs
        (guild_id, action, entity_type, entity_id, actor_discord_id, actor_username, reason, details)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      guildId,
      entry.action,
      entry.entity_type,
      entry.entity_id == null ? null : String(entry.entity_id),
      entry.actor_discord_id || null,
      entry.actor_username || null,
      entry.reason || null,
      entry.details ? JSON.stringify(entry.details) : null
    ).run();
  } catch (e) {
    console.warn("[action-log] write failed", e);
  }
}
async function postLogEmbed(env, guildId, embed2, kind) {
  try {
    const channelId = (await getSetting(env, guildId, LOG_CHANNEL_KEYS[kind])).trim() || (await getSetting(env, guildId, LEGACY_LOG_CHANNEL_KEY)).trim();
    if (!/^\d+$/.test(channelId) || !env.DISCORD_BOT_TOKEN) return false;
    const payload = {
      embeds: [{
        title: embed2.title,
        description: clip(embed2.description || "", 4e3),
        color: embed2.color || 9807270,
        fields: (embed2.fields || []).map((f) => ({
          name: clip(f.name, 256),
          value: clip(f.value || "\u2014", 1e3),
          inline: !!f.inline
        })),
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      }]
    };
    const r = await fetch(`${env.DISCORD_API_ENDPOINT}/channels/${channelId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    if (!r.ok) {
      console.warn("[action-log] discord post failed", r.status);
      return false;
    }
    return true;
  } catch (e) {
    console.warn("[action-log] discord post error", e);
    return false;
  }
}

// workers/api/src/contract-value.ts
var YES = /* @__PURE__ */ new Set(["YES", "TRUE", "1", "\u0414\u0410", "\u0414\u0430", "\u0434\u0430"]);
var isYes = (v) => YES.has(String(v ?? "").trim());
var num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
function asList(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") {
    return v.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
  }
  return [];
}
function contractBasePrice(contractType, storedPrice, rawDetails, prices2) {
  const det = rawDetails && typeof rawDetails === "object" ? rawDetails : {};
  const fields = det.fields && typeof det.fields === "object" ? det.fields : {};
  const payout = det.payout && typeof det.payout === "object" ? det.payout : {};
  const get = (key) => {
    if (det[key] !== void 0 && det[key] !== null) return det[key];
    if (payout[key] !== void 0 && payout[key] !== null) return payout[key];
    return fields[key];
  };
  const p = (key) => num(prices2[key]);
  let base = 0;
  switch (contractType) {
    case "\u0430\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u044F":
      base = num(storedPrice) || num(get("price"));
      break;
    case "\u0430\u0442\u0435\u043B\u044C\u0435":
      base = num(get("totalUniforms")) * p("atelier.uniform");
      break;
    case "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0441\u0434\u0430\u0447\u0430": {
      const oreMap = {
        "\u0416\u0435\u043B\u0435\u0437\u043D\u0430\u044F \u0440\u0443\u0434\u0430": "ore.delivery.iron",
        "\u0421\u0435\u0440\u0435\u0431\u0440\u044F\u043D\u0430\u044F \u0440\u0443\u0434\u0430": "ore.delivery.silver",
        "\u041C\u0435\u0434\u043D\u0430\u044F \u0440\u0443\u0434\u0430": "ore.delivery.copper",
        "\u041E\u043B\u043E\u0432\u044F\u043D\u043D\u0430\u044F \u0440\u0443\u0434\u0430": "ore.delivery.tin",
        "\u0417\u043E\u043B\u043E\u0442\u0430\u044F \u0440\u0443\u0434\u0430": "ore.delivery.gold"
      };
      base = p(oreMap[String(get("oreType") || "")] || "");
      break;
    }
    case "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0434\u043E\u0431\u044B\u0447\u0430":
      base = num(get("iron")) * p("ore_unit:iron") + num(get("silver")) * p("ore_unit:silver") + num(get("copper")) * p("ore_unit:copper") + num(get("tin")) * p("ore_unit:tin") + num(get("gold")) * p("ore_unit:gold");
      break;
    case "\u0442\u043E\u0432\u0430\u0440\u044B":
      base = (isYes(get("delivery")) ? p("goods.delivery") : 0) + (isYes(get("loading")) ? p("goods.loading") : 0);
      break;
    case "\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-\u043C\u0430\u0440\u043A\u0435\u0442\u043F\u043B\u0435\u0439\u0441":
      base = asList(get("links")).length * p("agit:marketplace_link");
      break;
    case "\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-wn": {
      const cat = String(get("wnCategory") || "").toLowerCase();
      const key = cat.includes("\u0437\u0435\u043B\u0435\u043D") ? "agit:wn_green" : cat.includes("\u0443\u0432\u0435\u0434\u043E\u043C\u043B") ? "agit:wn_notice" : cat.includes("\u043E\u0431\u0437\u0432\u043E\u043D") ? "agit:wn_notice" : "";
      let count = num(get("wn_screenshots_count"));
      if (!count && Array.isArray(det.attachments)) count = det.attachments.length;
      base = key ? count * p(key) : 0;
      break;
    }
    case "\u0442\u044E\u043D\u0438\u043D\u0433":
      base = p("tuning:with_screenshot");
      break;
    case "\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B":
      base = p("courier:delivery");
      break;
    default:
      base = 0;
  }
  if (!base && contractType !== "\u0434\u0430\u0440\u044B-\u043C\u043E\u0440\u044F" && contractType !== "\u0430\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u044F") {
    return num(storedPrice);
  }
  return base;
}

// workers/api/src/routes/guilds.ts
var guilds = new Hono2();
function reqOrNull(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n) || n > 1e6) return null;
  return n;
}
function activeBonusWeek() {
  const shifted = new Date(Date.now() + 3 * 36e5);
  let day2 = (shifted.getUTCDay() + 6) % 7;
  if (day2 === 0 && shifted.getUTCHours() < 7) day2 = 7;
  const mon = new Date(Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate() - day2
  ));
  const sun = new Date(mon.getTime() + 6 * 864e5);
  const weekStart = mon.toISOString().slice(0, 10);
  const weekEnd = sun.toISOString().slice(0, 10);
  const deadline = Date.parse(`${weekEnd}T00:00:00Z`) + 28 * 36e5;
  return { week_start: weekStart, week_end: weekEnd, deadline_ms: deadline, locked: Date.now() > deadline };
}
guilds.get("/", async (c) => {
  if (!await requireAuth(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const result = await c.env.DB.prepare(
    "SELECT guild_id, guild_name, is_active, joined_at FROM guilds WHERE is_active = 1"
  ).all();
  return c.json(result.results);
});
guilds.get("/:guildId", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await requireAuth(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const guild = await c.env.DB.prepare(
    "SELECT * FROM guilds WHERE guild_id = ?"
  ).bind(guildId).first();
  if (!guild) {
    return c.json({ error: "Guild not found" }, 404);
  }
  const counts = await c.env.DB.prepare(
    `SELECT
      (SELECT COUNT(*) FROM users WHERE guild_id = ?) as total_users,
      (SELECT COUNT(*) FROM contracts WHERE guild_id = ?) as total_contracts,
      (SELECT COUNT(*) FROM contracts WHERE guild_id = ? AND status = 'pending') as pending_contracts`
  ).bind(guildId, guildId, guildId).first();
  return c.json({ ...guild, ...counts });
});
guilds.get("/:guildId/settings", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await requireAuth(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const settings = await c.env.DB.prepare(
    "SELECT * FROM guild_settings WHERE guild_id = ?"
  ).bind(guildId).all();
  const settingsObj = {};
  const updatedObj = {};
  for (const setting of settings.results) {
    settingsObj[setting.setting_key] = setting.setting_value;
    updatedObj[setting.setting_key] = setting.updated_at;
  }
  return c.json({ settings: settingsObj, updated_at: updatedObj });
});
guilds.put("/:guildId/settings", async (c) => {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const token = header.substring(7);
  const isBot3 = !!c.env.SYNC_SECRET && token === c.env.SYNC_SECRET;
  let role = null;
  let tokenGuild;
  if (!isBot3) {
    const payload = await verifyToken(token, c.env.SECRET_KEY);
    if (!payload) {
      return c.json({ error: "Forbidden" }, 403);
    }
    role = payload.role;
    tokenGuild = payload.guild_id;
  }
  const guildId = c.req.param("guildId");
  const { settings } = await c.req.json();
  if (!settings || typeof settings !== "object") {
    return c.json({ error: "Missing settings" }, 400);
  }
  if (!isBot3 && role !== "owner" && tokenGuild !== guildId) {
    return c.json({ error: "Not an admin of this guild" }, 403);
  }
  if (!isBot3 && role !== "owner" && role !== "admin") {
    return c.json({ error: "Admin access required" }, 403);
  }
  if (!isBot3 && role !== "owner") {
    const ownerOnly = [
      "panel_admin_role_ids",
      "bonus_manage_role_ids",
      "action_log_channel_id",
      ...LOG_CHANNEL_SETTING_KEYS
    ];
    if (ownerOnly.some((key) => key in settings)) {
      return c.json({ error: "Only owner can bind these roles/channels" }, 403);
    }
  }
  for (const [key, value] of Object.entries(settings)) {
    await c.env.DB.prepare(
      `INSERT INTO guild_settings (guild_id, setting_key, setting_value, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(guild_id, setting_key) DO UPDATE SET setting_value = ?, updated_at = CURRENT_TIMESTAMP`
    ).bind(guildId, key, value, value).run();
  }
  return c.json({ message: "Settings updated" });
});
guilds.get("/:guildId/modules", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await requireAuth(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const modules = await c.env.DB.prepare(
    "SELECT * FROM guild_modules WHERE guild_id = ?"
  ).bind(guildId).all();
  return c.json({ modules: modules.results });
});
guilds.put("/:guildId/modules/:moduleName", async (c) => {
  const caller3 = await requireAuth(c, c.env);
  if (!caller3) return c.json({ error: "Forbidden" }, 403);
  const guildId = c.req.param("guildId");
  if (!caller3.isBot && caller3.role !== "owner" && caller3.guild_id !== guildId) {
    return c.json({ error: "Not an admin of this guild" }, 403);
  }
  if (!caller3.isBot && caller3.role !== "owner" && caller3.role !== "admin") {
    return c.json({ error: "Admin access required" }, 403);
  }
  const moduleName = c.req.param("moduleName");
  const isEnabled = c.req.query("is_enabled") === "true";
  await c.env.DB.prepare(
    `INSERT INTO guild_modules (guild_id, module_name, is_enabled)
     VALUES (?, ?, ?)
     ON CONFLICT(guild_id, module_name) DO UPDATE SET is_enabled = ?`
  ).bind(guildId, moduleName, isEnabled ? 1 : 0, isEnabled ? 1 : 0).run();
  return c.json({ message: "Module updated" });
});
guilds.get("/:guildId/discord-roles", async (c) => {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const token = header.substring(7);
  const isBot3 = !!c.env.SYNC_SECRET && token === c.env.SYNC_SECRET;
  if (!isBot3) {
    const payload = await verifyToken(token, c.env.SECRET_KEY);
    if (!payload || payload.role !== "owner" && payload.role !== "admin") {
      return c.json({ error: "Admin access required" }, 403);
    }
  }
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: "Discord bot token not configured" }, 502);
  }
  const guildId = c.req.param("guildId");
  const resp = await fetch(`${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/roles`, {
    headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` }
  });
  if (!resp.ok) {
    return c.json({ error: "Failed to fetch Discord roles" }, 502);
  }
  const roles = await resp.json();
  return c.json({
    roles: roles.map((r) => ({ id: r.id, name: r.name, color: r.color, position: r.position })).sort((a, b) => b.position - a.position)
  });
});
guilds.get("/:guildId/discord-members", async (c) => {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return c.json({ error: "Forbidden" }, 403);
  const token = header.substring(7);
  const isBot3 = !!c.env.SYNC_SECRET && token === c.env.SYNC_SECRET;
  const guildId = c.req.param("guildId");
  if (!isBot3) {
    const payload = await verifyToken(token, c.env.SECRET_KEY);
    if (!payload || payload.role !== "owner" && payload.role !== "admin") {
      return c.json({ error: "Admin access required" }, 403);
    }
    if (payload.role !== "owner" && payload.guild_id !== guildId) {
      return c.json({ error: "Forbidden" }, 403);
    }
  }
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: "Discord bot token not configured" }, 502);
  }
  const raw2 = [];
  let after = null;
  for (let page = 0; page < 5; page++) {
    const url = `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members?limit=1000` + (after ? `&after=${encodeURIComponent(after)}` : "");
    const resp = await fetch(url, { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } });
    if (!resp.ok) return c.json({ error: "Failed to fetch Discord members" }, 502);
    const chunk = await resp.json();
    raw2.push(...chunk);
    if (chunk.length < 1e3) break;
    after = chunk[chunk.length - 1]?.user?.id || null;
    if (!after) break;
  }
  const perms = await c.env.DB.prepare(
    "SELECT discord_id, role FROM permissions WHERE guild_id = ?"
  ).bind(guildId).all();
  const permMap = {};
  for (const p of perms.results) {
    permMap[p.discord_id] = p.role;
  }
  const members = raw2.filter((m) => m.user && !m.user.bot).map((m) => ({
    discord_id: m.user.id,
    username: m.user.global_name || m.user.username,
    handle: m.user.username,
    avatar: m.user.avatar ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=128` : null,
    panel_role: permMap[m.user.id] || null
  })).sort((a, b) => a.username.localeCompare(b.username));
  return c.json({ members, total: members.length });
});
guilds.get("/:guildId/discord-channels", async (c) => {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const token = header.substring(7);
  const isBot3 = !!c.env.SYNC_SECRET && token === c.env.SYNC_SECRET;
  if (!isBot3) {
    const payload = await verifyToken(token, c.env.SECRET_KEY);
    if (!payload || payload.role !== "owner" && payload.role !== "admin") {
      return c.json({ error: "Admin access required" }, 403);
    }
  }
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: "Discord bot token not configured" }, 502);
  }
  const guildId = c.req.param("guildId");
  const resp = await fetch(`${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/channels`, {
    headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` }
  });
  if (!resp.ok) {
    return c.json({ error: "Failed to fetch Discord channels" }, 502);
  }
  const channels = await resp.json();
  return c.json({
    channels: channels.filter((ch) => ch.type === 0 || ch.type === 5).map((ch) => ({ id: ch.id, name: ch.name, type: ch.type }))
  });
});
guilds.get("/:guildId/dashboard", async (c) => {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const payload = await verifyToken(header.substring(7), c.env.SECRET_KEY);
  if (!payload) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const isOwner2 = payload.user_type === "owner";
  const guildId = c.req.param("guildId");
  if (!isOwner2 && payload.guild_id !== guildId) {
    return c.json({ error: "Forbidden" }, 403);
  }
  if (!isOwner2 && !payload.discord_id) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const discordId = payload.discord_id || "";
  let membersTotal = null;
  let membersOnline = null;
  let guildName = null;
  if (c.env.DISCORD_BOT_TOKEN) {
    try {
      const resp = await fetch(
        `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}?with_counts=true`,
        { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
      );
      if (resp.ok) {
        const g = await resp.json();
        membersTotal = g.approximate_member_count ?? null;
        membersOnline = g.approximate_presence_count ?? null;
        guildName = g.name ?? null;
      }
    } catch {
    }
  }
  const roles = await c.env.DB.prepare(
    `SELECT role, COUNT(*) as c FROM permissions WHERE guild_id = ? AND role IN ('admin','recruiter') GROUP BY role`
  ).bind(guildId).all();
  let admins = 0;
  let recruiters = 0;
  for (const r of roles.results) {
    if (r.role === "admin") admins = r.c;
    if (r.role === "recruiter") recruiters = r.c;
  }
  const mine = await c.env.DB.prepare(
    `SELECT status, COUNT(*) as c FROM contracts WHERE guild_id = ? AND discord_id = ? GROUP BY status`
  ).bind(guildId, discordId).all();
  const myContracts = { total: 0, approved: 0, pending: 0, rejected: 0 };
  for (const r of mine.results) {
    myContracts.total += r.c;
    if (r.status in myContracts) myContracts[r.status] = r.c;
  }
  const allTimeBonus = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(amount), 0) as s, COUNT(*) as c FROM bonus_reports
     WHERE guild_id = ? AND recipient_discord_id = ? AND status = 'approved'`
  ).bind(guildId, discordId).first();
  const byTypeRows = await c.env.DB.prepare(
    `SELECT contract_type, COUNT(*) as c FROM contracts
     WHERE guild_id = ? AND discord_id = ? AND status = 'approved'
     GROUP BY contract_type ORDER BY c DESC`
  ).bind(guildId, discordId).all();
  const acceptedContracts = await c.env.DB.prepare(
    `SELECT id, contract_type, price, created_at FROM contracts
     WHERE guild_id = ? AND discord_id = ? AND status = 'approved'
     ORDER BY created_at DESC LIMIT 300`
  ).bind(guildId, discordId).all();
  const recent = await c.env.DB.prepare(
    "SELECT id, contract_type, price, status, created_at FROM contracts WHERE guild_id = ? AND discord_id = ? ORDER BY created_at DESC LIMIT 5"
  ).bind(guildId, discordId).all();
  const staff = [];
  const callerRole = payload.role;
  if (payload.user_type === "owner" || callerRole === "admin") {
    try {
      const prow = await c.env.DB.prepare(
        "SELECT discord_id, role FROM permissions WHERE guild_id = ? AND role IN ('admin','recruiter')"
      ).bind(guildId).all();
      const activeWeek = activeBonusWeek();
      const ws = activeWeek.week_start;
      const we = activeWeek.week_end;
      const prices2 = await c.env.DB.prepare("SELECT item_key, price FROM prices").all();
      const pmap = {};
      for (const pr of prices2.results) {
        pmap[pr.item_key] = Number(pr.price || 0);
      }
      const ranks2 = await c.env.DB.prepare(
        "SELECT role_id, sort_order FROM ranks WHERE guild_id = ?"
      ).bind(guildId).all();
      for (const p of prow.results) {
        const cc = await c.env.DB.prepare(
          `SELECT status, COUNT(*) as c FROM contracts WHERE guild_id = ? AND discord_id = ? GROUP BY status`
        ).bind(guildId, p.discord_id).all();
        const counts = { total: 0, approved: 0, pending: 0, rejected: 0 };
        for (const r of cc.results) {
          counts.total += r.c;
          if (r.status in counts) counts[r.status] = r.c;
        }
        const wc = await c.env.DB.prepare(
          `SELECT contract_type, price, details, created_at FROM contracts
           WHERE guild_id = ? AND discord_id = ? AND status = 'approved'`
        ).bind(guildId, p.discord_id).all();
        const byType = {};
        let weekContracts = 0;
        let weekRank = 0;
        let weekTuning = 0;
        let weekCount = 0;
        let rankSort = 0;
        try {
          if (c.env.DISCORD_BOT_TOKEN) {
            const mresp = await fetch(
              `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${p.discord_id}`,
              { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
            );
            if (mresp.ok) {
              const member = await mresp.json();
              for (const r of ranks2.results) {
                if (r.role_id && (member.roles || []).includes(r.role_id)) {
                  rankSort = Math.max(rankSort, r.sort_order || 0);
                }
              }
            }
          }
        } catch {
        }
        for (const w of wc.results) {
          const s = String(w.created_at || "");
          let d = "";
          let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
          if (m) d = `${m[1]}-${m[2]}-${m[3]}`;
          else {
            m = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(s);
            if (m) d = `${m[3]}-${m[2]}-${m[1]}`;
          }
          if (!d || d < ws || d > we) continue;
          weekCount++;
          const ct = w.contract_type;
          byType[ct] = (byType[ct] || 0) + 1;
          let det = {};
          try {
            det = JSON.parse(w.details || "{}");
          } catch {
          }
          const base = contractBasePrice(ct, w.price, det, pmap);
          weekContracts += base;
          if (ct === "\u0442\u043E\u0432\u0430\u0440\u044B" || ct === "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0441\u0434\u0430\u0447\u0430") weekRank += rankSort * 1e3;
          if (ct === "\u0442\u044E\u043D\u0438\u043D\u0433" || ct === "\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B") weekTuning += rankSort * 100;
        }
        const bw = await c.env.DB.prepare(
          `SELECT COALESCE(SUM(amount), 0) as s FROM bonus_reports
           WHERE guild_id = ? AND recipient_discord_id = ? AND status = 'approved'
           AND week_start = ? AND week_end = ?`
        ).bind(guildId, p.discord_id, ws, we).first();
        let username = null;
        try {
          if (c.env.DISCORD_BOT_TOKEN) {
            const ur = await fetch(`${c.env.DISCORD_API_ENDPOINT}/users/${p.discord_id}`, {
              headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` }
            });
            if (ur.ok) {
              const uj = await ur.json();
              username = uj.username;
            }
          }
        } catch {
        }
        staff.push({
          discord_id: p.discord_id,
          username,
          role: p.role,
          contracts: counts,
          bonus_week: bw?.s || 0,
          week: {
            week_start: ws,
            week_end: we,
            count: weekCount,
            by_type: byType,
            contracts: weekContracts,
            rank: weekRank,
            tuning: weekTuning,
            total: weekContracts + weekRank + weekTuning
          }
        });
      }
    } catch {
    }
  }
  let myRank = null;
  let myRankId = null;
  let rankRows = [];
  try {
    if (c.env.DISCORD_BOT_TOKEN) {
      const mresp = await fetch(
        `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${discordId}`,
        { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
      );
      if (mresp.ok) {
        const member = await mresp.json();
        const ranks2 = await c.env.DB.prepare(
          "SELECT id, name, role_id, sort_order FROM ranks WHERE guild_id = ?"
        ).bind(guildId).all();
        rankRows = ranks2.results;
        let best = null;
        for (const r of rankRows) {
          if (r.role_id && (member.roles || []).includes(r.role_id)) {
            if (!best || r.sort_order > best.sort_order) best = r;
          }
        }
        if (best) {
          myRank = best.name;
          myRankId = best.id;
        }
      }
    }
  } catch {
  }
  let progress2 = null;
  try {
    if (myRankId !== null) {
      const sorted = [...rankRows].sort((a, b) => a.sort_order - b.sort_order);
      const idx = sorted.findIndex((r) => r.id === myRankId);
      const next = sorted[idx + 1];
      if (next) {
        const u = await c.env.DB.prepare(
          `SELECT family_total, tuning_total FROM users WHERE guild_id = ? AND discord_id = ?`
        ).bind(guildId, discordId).first();
        const famCount = await c.env.DB.prepare(
          `SELECT COUNT(*) as c FROM contracts WHERE guild_id = ? AND discord_id = ?
           AND status = 'approved' AND contract_type NOT IN
           ('\u0442\u044E\u043D\u0438\u043D\u0433', '\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B', '\u0430\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u044F', '\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F \u0434\u043E\u0431\u044B\u0447\u0430', '\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0434\u043E\u0431\u044B\u0447\u0430',
            '\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438 \u043C\u0430\u0440\u043A\u0435\u0442\u043F\u043B\u0435\u0439\u0441', '\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-\u043C\u0430\u0440\u043A\u0435\u0442\u043F\u043B\u0435\u0439\u0441', '\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438 wn', '\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-wn')`
        ).bind(guildId, discordId).first();
        const perCount = await c.env.DB.prepare(
          `SELECT COUNT(*) as c FROM contracts WHERE guild_id = ? AND discord_id = ?
           AND status = 'approved' AND contract_type IN ('\u0442\u044E\u043D\u0438\u043D\u0433', '\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B')`
        ).bind(guildId, discordId).first();
        const fam = u ? { c: Number(u.family_total || 0) } : famCount || { c: 0 };
        const per = u ? { c: Number(u.tuning_total || 0) } : perCount || { c: 0 };
        const reqMain = await c.env.DB.prepare(
          "SELECT family_contracts, admin_only FROM rank_requirements_main WHERE rank_from = ? AND rank_to = ?"
        ).bind(myRankId, next.id).first();
        const reqAlt = await c.env.DB.prepare(
          "SELECT family_contracts, tuning_contracts, admin_only FROM rank_requirements_alt WHERE rank_from = ? AND rank_to = ?"
        ).bind(myRankId, next.id).first();
        const adminOnly = !!Number(reqMain?.admin_only || 0) || !!Number(reqAlt?.admin_only || 0) || [reqMain?.family_contracts, reqAlt?.family_contracts, reqAlt?.tuning_contracts].some((v) => Number(v || 0) > 1e6);
        progress2 = {
          next_rank: next.name,
          admin_only: adminOnly,
          family_done: fam?.c || 0,
          family_need: reqOrNull(reqMain?.family_contracts),
          personal_done: per?.c || 0,
          personal_need: reqOrNull(reqAlt?.tuning_contracts),
          alt_family_need: reqOrNull(reqAlt?.family_contracts)
        };
      }
    }
  } catch {
  }
  return c.json({
    guild_name: guildName,
    members_total: membersTotal,
    members_online: membersOnline,
    admins,
    recruiters,
    my_contracts: myContracts,
    my_contracts_completed_all_time: myContracts.approved || 0,
    my_contracts_by_type_all_time: byTypeRows.results,
    my_accepted_contracts_all_time: acceptedContracts.results,
    my_bonus_total_all_time: allTimeBonus?.s || 0,
    my_bonus_reports_all_time: allTimeBonus?.c || 0,
    bonus_week: activeBonusWeek(),
    my_recent: recent.results,
    my_rank: myRank,
    progress: progress2,
    staff
  });
});
guilds.get("/:guildId/family", async (c) => {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const token = header.substring(7);
  const isBot3 = !!c.env.SYNC_SECRET && token === c.env.SYNC_SECRET;
  if (!isBot3) {
    const payload = await verifyToken(token, c.env.SECRET_KEY);
    if (!payload || payload.role !== "owner" && payload.role !== "admin") {
      return c.json({ error: "Admin access required" }, 403);
    }
    if (payload.role !== "owner" && payload.guild_id !== c.req.param("guildId")) {
      return c.json({ error: "Forbidden" }, 403);
    }
  }
  const guildId = c.req.param("guildId");
  const famRow = await c.env.DB.prepare(
    "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = 'family_member_role_ids'"
  ).bind(guildId).first();
  const famIds = (famRow?.setting_value || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (famIds.length === 0) {
    return c.json({ error: "\u041D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D\u044B \u0441\u0435\u043C\u0435\u0439\u043D\u044B\u0435 \u0440\u043E\u043B\u0438 (\u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430 \u0420\u043E\u043B\u0438)" }, 400);
  }
  if (!c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: "Discord bot token not configured" }, 502);
  }
  const resp = await fetch(
    `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members?limit=1000`,
    { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
  );
  if (!resp.ok) {
    return c.json({ error: "Failed to fetch Discord members" }, 502);
  }
  const members = await resp.json();
  const family = members.filter((m) => (m.roles || []).some((r) => famIds.includes(r)));
  const perms = await c.env.DB.prepare(
    "SELECT discord_id, role FROM permissions WHERE guild_id = ?"
  ).bind(guildId).all();
  const permMap = {};
  for (const p of perms.results) {
    permMap[p.discord_id] = p.role;
  }
  const stats = await c.env.DB.prepare(
    "SELECT discord_id, status, COUNT(*) as c FROM contracts WHERE guild_id = ? GROUP BY discord_id, status"
  ).bind(guildId).all();
  const statMap = {};
  for (const s of stats.results) {
    const e = statMap[s.discord_id] = statMap[s.discord_id] || { total: 0, approved: 0, pending: 0, rejected: 0 };
    e.total += s.c;
    if (s.status in e) e[s.status] = s.c;
  }
  return c.json({
    members: family.map((m) => ({
      discord_id: m.user.id,
      username: m.user.username,
      avatar: m.user.avatar ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=128` : null,
      panel_role: permMap[m.user.id] || "user",
      contracts: statMap[m.user.id] || { total: 0, approved: 0, pending: 0, rejected: 0 }
    }))
  });
});
guilds.get("/:guildId/leaderboard", async (c) => {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const payload = await verifyToken(header.substring(7), c.env.SECRET_KEY);
  if (!payload?.discord_id) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const guildId = c.req.param("guildId");
  if (payload.user_type !== "owner" && payload.guild_id !== guildId) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const famRow = await c.env.DB.prepare(
    "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = 'family_member_role_ids'"
  ).bind(guildId).first();
  const famIds = (famRow?.setting_value || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (famIds.length === 0 || !c.env.DISCORD_BOT_TOKEN) {
    return c.json({ error: "\u041D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D\u044B \u0441\u0435\u043C\u0435\u0439\u043D\u044B\u0435 \u0440\u043E\u043B\u0438" }, 400);
  }
  const resp = await fetch(
    `${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members?limit=1000`,
    { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
  );
  if (!resp.ok) {
    return c.json({ error: "Failed to fetch members" }, 502);
  }
  const members = await resp.json();
  const family = members.filter((m) => (m.roles || []).some((r) => famIds.includes(r)));
  const ranks2 = await c.env.DB.prepare(
    "SELECT id, name, role_id, sort_order FROM ranks WHERE guild_id = ? ORDER BY sort_order ASC"
  ).bind(guildId).all();
  const rankRows = ranks2.results;
  const reqMain = await c.env.DB.prepare("SELECT rank_from, rank_to, family_contracts, admin_only FROM rank_requirements_main").all();
  const reqAlt = await c.env.DB.prepare("SELECT rank_from, rank_to, family_contracts, tuning_contracts, admin_only FROM rank_requirements_alt").all();
  const mainMap = {};
  const mainAdmin = {};
  for (const r of reqMain.results) {
    const key = `${r.rank_from}->${r.rank_to}`;
    mainMap[key] = r.family_contracts;
    mainAdmin[key] = !!Number(r.admin_only || 0);
  }
  const altMap = {};
  for (const r of reqAlt.results) {
    altMap[`${r.rank_from}->${r.rank_to}`] = r;
  }
  const syncedTotals = await c.env.DB.prepare(
    `SELECT discord_id, family_total, tuning_total FROM users WHERE guild_id = ?`
  ).bind(guildId).all();
  const famCounts = await c.env.DB.prepare(
    `SELECT discord_id, COUNT(*) as c FROM contracts WHERE guild_id = ? AND status = 'approved'
     AND contract_type NOT IN ('\u0442\u044E\u043D\u0438\u043D\u0433', '\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B', '\u0430\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u044F', '\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F \u0434\u043E\u0431\u044B\u0447\u0430',
     '\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0434\u043E\u0431\u044B\u0447\u0430', '\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438 \u043C\u0430\u0440\u043A\u0435\u0442\u043F\u043B\u0435\u0439\u0441', '\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-\u043C\u0430\u0440\u043A\u0435\u0442\u043F\u043B\u0435\u0439\u0441', '\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438 wn', '\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-wn')
     GROUP BY discord_id`
  ).bind(guildId).all();
  const perCounts = await c.env.DB.prepare(
    `SELECT discord_id, COUNT(*) as c FROM contracts WHERE guild_id = ? AND status = 'approved'
     AND contract_type IN ('\u0442\u044E\u043D\u0438\u043D\u0433', '\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B') GROUP BY discord_id`
  ).bind(guildId).all();
  const famMap = {};
  for (const r of famCounts.results) famMap[r.discord_id] = r.c;
  const perMap = {};
  for (const r of perCounts.results) perMap[r.discord_id] = r.c;
  for (const r of syncedTotals.results) {
    famMap[r.discord_id] = Number(r.family_total || 0);
    perMap[r.discord_id] = Number(r.tuning_total || 0);
  }
  const sorted = [...rankRows].sort((a, b) => a.sort_order - b.sort_order);
  const board = family.map((m) => {
    let best = null;
    for (const r of rankRows) {
      if (r.role_id && (m.roles || []).includes(r.role_id)) {
        if (!best || r.sort_order > best.sort_order) best = r;
      }
    }
    let next = null;
    let need = {
      family: null,
      altFamily: null,
      personal: null,
      adminOnly: false
    };
    if (best) {
      const idx = sorted.findIndex((r) => r.id === best.id);
      const nx = sorted[idx + 1];
      if (nx) {
        next = nx;
        const alt = altMap[`${best.id}->${nx.id}`];
        need = {
          family: reqOrNull(mainMap[`${best.id}->${nx.id}`]),
          altFamily: reqOrNull(alt?.family_contracts),
          personal: reqOrNull(alt?.tuning_contracts),
          adminOnly: !!mainAdmin[`${best.id}->${nx.id}`] || !!Number(alt?.admin_only || 0) || [
            mainMap[`${best.id}->${nx.id}`],
            alt?.family_contracts,
            alt?.tuning_contracts
          ].some((v) => Number(v || 0) > 1e6)
        };
      }
    }
    return {
      discord_id: m.user.id,
      username: m.user.username,
      avatar: m.user.avatar ? `https://cdn.discordapp.com/avatars/${m.user.id}/${m.user.avatar}.png?size=128` : null,
      rank: best?.name || null,
      rank_order: best?.sort_order || 0,
      next_rank: next?.name || null,
      admin_only: need.adminOnly,
      family_done: famMap[m.user.id] || 0,
      family_need: need.family,
      alt_family_need: need.altFamily,
      personal_done: perMap[m.user.id] || 0,
      personal_need: need.personal
    };
  });
  board.sort((a, b) => b.rank_order - a.rank_order || b.family_done - a.family_done);
  return c.json({ members: board });
});
var guildsRoutes = guilds;

// workers/api/src/contract-details.ts
var CONTRACT_TYPE_LABELS = {
  "\u0430\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u044F": "\u0410\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u044F",
  "\u0434\u0430\u0440\u044B-\u043C\u043E\u0440\u044F": "\u0414\u0430\u0440\u044B \u043C\u043E\u0440\u044F",
  "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0441\u0434\u0430\u0447\u0430": "\u041C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F \u2014 \u0441\u0434\u0430\u0447\u0430",
  "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0434\u043E\u0431\u044B\u0447\u0430": "\u041C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F \u2014 \u0434\u043E\u0431\u044B\u0447\u0430",
  "\u0442\u043E\u0432\u0430\u0440\u044B": "\u0422\u043E\u0432\u0430\u0440\u044B",
  "\u0430\u0442\u0435\u043B\u044C\u0435": "\u0410\u0442\u0435\u043B\u044C\u0435",
  "\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-\u043C\u0430\u0440\u043A\u0435\u0442\u043F\u043B\u0435\u0439\u0441": "\u0410\u0433\u0438\u0442\u0430\u0446\u0438\u0438 \u2014 \u043C\u0430\u0440\u043A\u0435\u0442\u043F\u043B\u0435\u0439\u0441",
  "\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-wn": "\u0410\u0433\u0438\u0442\u0430\u0446\u0438\u0438 \u2014 WN",
  "\u0442\u044E\u043D\u0438\u043D\u0433": "\u0422\u044E\u043D\u0438\u043D\u0433",
  "\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B": "\u041A\u0443\u0440\u044C\u0435\u0440 \u0435\u0434\u044B"
};
var FIELD_LABELS = {
  price: "\u0421\u0443\u043C\u043C\u0430",
  fishType: "\u0412\u0438\u0434 \u0440\u044B\u0431\u044B",
  fishQty: "\u041A\u043E\u043B\u0438\u0447\u0435\u0441\u0442\u0432\u043E",
  oreType: "\u0420\u0443\u0434\u0430",
  iron: "\u0416\u0435\u043B\u0435\u0437\u043E",
  silver: "\u0421\u0435\u0440\u0435\u0431\u0440\u043E",
  copper: "\u041C\u0435\u0434\u044C",
  tin: "\u041E\u043B\u043E\u0432\u043E",
  gold: "\u0417\u043E\u043B\u043E\u0442\u043E",
  loading: "\u041F\u043E\u0433\u0440\u0443\u0437\u043A\u0430",
  delivery: "\u0414\u043E\u0441\u0442\u0430\u0432\u043A\u0430",
  totalUniforms: "\u0424\u043E\u0440\u043C\u0430",
  links: "\u0421\u0441\u044B\u043B\u043A\u0438",
  wnCategory: "\u041A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u044F",
  wn_screenshots_count: "\u0421\u043A\u0440\u0438\u043D\u0448\u043E\u0442\u043E\u0432"
};
var BOOLEAN_KEYS = /* @__PURE__ */ new Set(["loading", "delivery"]);
var IGNORE_KEYS = /* @__PURE__ */ new Set(["payout", "images", "attachments", "upload", "fields"]);
var YES2 = /* @__PURE__ */ new Set(["YES", "TRUE", "1", "\u0414\u0410", "\u0414\u0430", "\u0434\u0430"]);
function normWn(v) {
  const s = String(v || "").toLowerCase();
  if (s.includes("\u0437\u0435\u043B\u0435\u043D")) return "\u0417\u0435\u043B\u0435\u043D\u043A\u0430(\u0447\u0430\u0442)";
  if (s.includes("\u0443\u0432\u0435\u0434\u043E\u043C\u043B") || s.includes("\u043E\u0431\u0437\u0432\u043E\u043D")) return "\u0423\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u0435";
  return String(v || "");
}
function valueText(key, value) {
  if (BOOLEAN_KEYS.has(key)) return YES2.has(String(value ?? "").trim()) ? "\u0414\u0430" : "\u041D\u0435\u0442";
  if (key === "wnCategory") return normWn(value);
  if (Array.isArray(value)) return value.map((x) => String(x)).join(", ");
  return String(value ?? "");
}
function contractTypeLabel(type) {
  return CONTRACT_TYPE_LABELS[type] || type;
}
function contractDetailsText(details) {
  if (!details || typeof details !== "object") return null;
  const det = details;
  const fields = det.fields && typeof det.fields === "object" ? det.fields : {};
  const merged = { ...fields };
  for (const [key, value] of Object.entries(det)) {
    if (IGNORE_KEYS.has(key) || key === "fields") continue;
    if (merged[key] === void 0) merged[key] = value;
  }
  const parts = [];
  for (const [key, value] of Object.entries(merged)) {
    if (IGNORE_KEYS.has(key) || value === void 0 || value === null) continue;
    let text = valueText(key, value);
    if (text.length > 300) text = text.slice(0, 300) + "\u2026";
    parts.push(`**${FIELD_LABELS[key] || key}**: ${text}`);
  }
  return parts.join("\n") || null;
}

// workers/api/src/routes/contracts.ts
var contracts = new Hono2();
async function caller(c, env) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.substring(7);
  if (env.SYNC_SECRET && token === env.SYNC_SECRET) return { role: "bot", guild_id: void 0, discord_id: void 0 };
  const payload = await verifyToken(token, env.SECRET_KEY);
  if (!payload) return null;
  if (payload.user_type === "owner") return { role: "owner", guild_id: void 0, discord_id: void 0 };
  return { role: payload.role || "user", guild_id: payload.guild_id, discord_id: payload.discord_id };
}
var SCREENSHOT_LIMITS = {
  "\u0430\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u044F": 1,
  "\u0434\u0430\u0440\u044B-\u043C\u043E\u0440\u044F": 3,
  "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0441\u0434\u0430\u0447\u0430": 1,
  "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0434\u043E\u0431\u044B\u0447\u0430": 3,
  "\u0442\u043E\u0432\u0430\u0440\u044B": 2,
  // по одному скриншоту на погрузку и доставку
  "\u0430\u0442\u0435\u043B\u044C\u0435": 5,
  "\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-\u043C\u0430\u0440\u043A\u0435\u0442\u043F\u043B\u0435\u0439\u0441": 0,
  "\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-wn": 10,
  "\u0442\u044E\u043D\u0438\u043D\u0433": 1,
  "\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B": 1
};
var AGITATION_TYPES = ["\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-\u043C\u0430\u0440\u043A\u0435\u0442\u043F\u043B\u0435\u0439\u0441", "\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-wn"];
var ALL_TYPES = ["\u0430\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u044F", "\u0434\u0430\u0440\u044B-\u043C\u043E\u0440\u044F", "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0441\u0434\u0430\u0447\u0430", "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0434\u043E\u0431\u044B\u0447\u0430", "\u0442\u043E\u0432\u0430\u0440\u044B", "\u0430\u0442\u0435\u043B\u044C\u0435", "\u0442\u044E\u043D\u0438\u043D\u0433", "\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B", ...AGITATION_TYPES];
async function takerNames(env, rows) {
  const ids = [...new Set(rows.map((r) => r.claimed_by).filter((id) => !!id))];
  const names = {};
  await Promise.all(ids.map(async (id) => {
    if (!env.DISCORD_BOT_TOKEN) return;
    try {
      const resp = await fetch(`${env.DISCORD_API_ENDPOINT}/users/${id}`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }
      });
      if (!resp.ok) return;
      const u = await resp.json();
      names[id] = u.discriminator && u.discriminator !== "0" ? `${u.username}#${u.discriminator}` : u.username;
    } catch {
    }
  }));
  return names;
}
async function withTaker(env, row) {
  const names = await takerNames(env, [row]);
  return { ...row, claimed_by_username: row.claimed_by ? names[row.claimed_by] || null : null };
}
var CLAIM_ROLE_KEY = "contracts_claim_role_ids";
async function claimRoleIds(env, guildId) {
  const row = await env.DB.prepare(
    "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = ?"
  ).bind(guildId, CLAIM_ROLE_KEY).first();
  return (row?.setting_value || "").split(",").map((s) => s.trim()).filter(Boolean);
}
async function memberHasAnyRole2(env, guildId, discordId, ids) {
  if (!ids.length || !discordId || !env.DISCORD_BOT_TOKEN) return false;
  try {
    const r = await fetch(`${env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${discordId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }
    });
    if (!r.ok) return false;
    const m = await r.json();
    return (m.roles || []).some((role) => ids.includes(role));
  } catch {
    return false;
  }
}
async function canClaimContracts(env, who, guildId) {
  if (who.role === "owner" || who.role === "bot") return true;
  if (who.guild_id !== guildId) return false;
  const ids = await claimRoleIds(env, guildId);
  if (!ids.length) return ["admin", "recruiter"].includes(who.role);
  return await memberHasAnyRole2(env, guildId, who.discord_id, ids);
}
contracts.get("/:guildId/contracts/", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await caller(c, c.env);
  if (!who) return c.json({ error: "Forbidden" }, 403);
  const status = c.req.query("status");
  const contractType = c.req.query("contract_type");
  const discordId = c.req.query("discord_id");
  const since = c.req.query("since");
  const limit = Math.min(parseInt(c.req.query("limit") || "200", 10) || 200, 500);
  let query = "SELECT * FROM contracts WHERE guild_id = ?";
  const params = [guildId];
  if (c.req.query("include_deleted") !== "1") query += " AND deleted_at IS NULL";
  const mayManage = await canManageBonuses(c.env, who, guildId);
  if (!["owner", "bot", "admin", "recruiter"].includes(who.role) && !mayManage) {
    if (!who.discord_id) return c.json({ error: "Forbidden" }, 403);
    query += " AND discord_id = ?";
    params.push(who.discord_id);
  } else if (who.role !== "owner" && who.role !== "bot" && who.guild_id !== guildId) {
    return c.json({ error: "Forbidden" }, 403);
  }
  if (status) {
    query += " AND status = ?";
    params.push(status);
  }
  if (contractType) {
    query += " AND contract_type = ?";
    params.push(contractType);
  }
  if (discordId) {
    query += " AND discord_id = ?";
    params.push(discordId);
  }
  if (since) {
    query += " AND (created_at >= ? OR updated_at >= ?)";
    params.push(since, since);
  }
  query += " ORDER BY created_at DESC LIMIT ?";
  params.push(limit);
  const result = await c.env.DB.prepare(query).bind(...params).all();
  const rows = result.results;
  const names = await takerNames(c.env, rows);
  return c.json(rows.map((r) => ({
    ...r,
    claimed_by_username: r.claimed_by ? names[r.claimed_by] || null : null
  })));
});
contracts.post("/:guildId/contracts/", async (c) => {
  const guildId = c.req.param("guildId");
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return c.json({ error: "\u0421\u0435\u0441\u0441\u0438\u044F \u0438\u0441\u0442\u0435\u043A\u043B\u0430, \u0432\u043E\u0439\u0434\u0438 \u0437\u0430\u043D\u043E\u0432\u043E" }, 401);
  const who = await caller(c, c.env);
  if (!who) return c.json({ error: "\u0421\u0435\u0441\u0441\u0438\u044F \u0438\u0441\u0442\u0435\u043A\u043B\u0430, \u0432\u043E\u0439\u0434\u0438 \u0437\u0430\u043D\u043E\u0432\u043E" }, 401);
  if (!who.discord_id) return c.json({ error: "\u041F\u043E\u0434\u0430\u0447\u0430 \u0442\u043E\u043B\u044C\u043A\u043E \u0447\u0435\u0440\u0435\u0437 Discord-\u0432\u0445\u043E\u0434" }, 403);
  if (who.role !== "owner" && who.guild_id !== guildId) return c.json({ error: "Forbidden" }, 403);
  const contentType = c.req.header("Content-Type") || "";
  let contractType = "";
  let price;
  let nickname;
  let details = {};
  let files = [];
  const fileSlots = [];
  if (contentType.includes("multipart/form-data")) {
    const form = await c.req.parseBody();
    try {
      const payload = JSON.parse(String(form["payload"] || "{}"));
      contractType = String(payload.contract_type || "").trim();
      price = payload.price !== void 0 ? Number(payload.price) : void 0;
      nickname = payload.nickname ? String(payload.nickname) : void 0;
      details = payload.details || {};
    } catch {
      return c.json({ error: "Bad payload" }, 400);
    }
    for (const [k, v] of Object.entries(form)) {
      if (k.startsWith("file_") && v instanceof File) {
        files.push(v);
        const m = /^file_(loading|delivery|main)_\d+$/.exec(k);
        fileSlots.push(m?.[1] || "");
      }
    }
  } else {
    const body = await c.req.json();
    contractType = String(body.contract_type || "").trim();
    price = body.price;
    nickname = body.nickname;
    details = body.details || {};
  }
  if (!ALL_TYPES.includes(contractType)) {
    return c.json({ error: "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0442\u0438\u043F \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u0430" }, 400);
  }
  if (who.role === "recruiter" && !AGITATION_TYPES.includes(contractType)) {
    return c.json({ error: "\u0420\u0435\u043A\u0440\u0443\u0442 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438" }, 403);
  }
  if (who.role === "user" && AGITATION_TYPES.includes(contractType)) {
    return c.json({ error: "\u042D\u0442\u043E\u0442 \u0442\u0438\u043F \u0442\u043E\u043B\u044C\u043A\u043E \u0434\u043B\u044F \u0440\u0435\u043A\u0440\u0443\u0442\u043E\u0432" }, 403);
  }
  if (who.role !== "owner") {
    const member = await c.env.DB.prepare(
      "SELECT 1 FROM users WHERE discord_id = ? AND guild_id = ? UNION SELECT 1 FROM permissions WHERE discord_id = ? AND guild_id = ? LIMIT 1"
    ).bind(who.discord_id, guildId, who.discord_id, guildId).first();
    if (!member) return c.json({ error: "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0442\u044C \u043C\u043E\u0433\u0443\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438 \u0441\u0435\u0440\u0432\u0435\u0440\u0430" }, 403);
  }
  const maxFiles = SCREENSHOT_LIMITS[contractType] ?? 10;
  if (maxFiles > 0 && files.length < 1) {
    return c.json({ error: "\u041F\u0440\u0438\u043A\u0440\u0435\u043F\u0438 \u0441\u043A\u0440\u0438\u043D\u0448\u043E\u0442" }, 400);
  }
  if (files.length > maxFiles) {
    return c.json({ error: `\u041C\u0430\u043A\u0441\u0438\u043C\u0443\u043C \u0444\u0430\u0439\u043B\u043E\u0432: ${maxFiles}` }, 400);
  }
  if (contractType === "\u0442\u043E\u0432\u0430\u0440\u044B") {
    const counts = {};
    for (const s of fileSlots) if (s) counts[s] = (counts[s] || 0) + 1;
    if ((counts.loading || 0) > 1 || (counts.delivery || 0) > 1) {
      return c.json({ error: "\u041F\u043E\u0433\u0440\u0443\u0437\u043A\u0430 \u0438 \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u0430 \u2014 \u043F\u043E \u043E\u0434\u043D\u043E\u043C\u0443 \u0441\u043A\u0440\u0438\u043D\u0448\u043E\u0442\u0443" }, 400);
    }
  }
  for (const f of files) {
    if (f.size > 8 * 1024 * 1024) {
      return c.json({ error: `\u0424\u0430\u0439\u043B ${f.name} \u0431\u043E\u043B\u044C\u0448\u0435 8 \u041C\u0411` }, 413);
    }
  }
  const attachments = [];
  if (files.length > 0) {
    if (!c.env.DISCORD_BOT_TOKEN) {
      return c.json({ error: "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0441\u043A\u0440\u0438\u043D\u043E\u0432 \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D\u0430" }, 502);
    }
    const srow = await c.env.DB.prepare(
      "SELECT setting_key, setting_value FROM guild_settings WHERE guild_id = ? AND setting_key IN ('contracts_upload_channel_id', 'contracts_log_channel_id')"
    ).bind(guildId).all();
    const sMap = {};
    for (const r of srow.results) {
      sMap[r.setting_key] = r.setting_value;
    }
    const channelId = sMap["contracts_upload_channel_id"] || sMap["contracts_log_channel_id"];
    if (!channelId) {
      return c.json({ error: "\u041D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D \u043A\u0430\u043D\u0430\u043B \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u0441\u043A\u0440\u0438\u043D\u043E\u0432 (\u0430\u0434\u043C\u0438\u043D: \u0423\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F)" }, 400);
    }
    const fd = new FormData();
    const pingRow = await c.env.DB.prepare(
      "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = 'contracts_ping_role_ids'"
    ).bind(guildId).first();
    const pingIds = (pingRow?.setting_value || "").split(",").map((s) => s.trim()).filter(Boolean);
    const pings = pingIds.map((id) => `<@&${id}>`).join(" ");
    const [staticRow, discordUser] = await Promise.all([
      c.env.DB.prepare(
        "SELECT static FROM users WHERE discord_id = ? AND guild_id = ?"
      ).bind(who.discord_id, guildId).first(),
      fetch(`${c.env.DISCORD_API_ENDPOINT}/users/${who.discord_id}`, {
        headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` }
      }).then((r) => r.ok ? r.json() : null).catch(() => null)
    ]);
    const detailText = contractDetailsText(details);
    const reportFields = [
      { name: "\u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442", value: contractTypeLabel(contractType), inline: true },
      { name: "\u0412\u044B\u043F\u043B\u0430\u0442\u0430", value: String(price ?? 0), inline: true },
      { name: "\u0421\u0442\u0430\u0442\u0438\u043A #", value: String(staticRow?.static || "\u2014"), inline: true }
    ];
    if (nickname && nickname !== who.discord_id) {
      reportFields.push({ name: "\u0421\u0434\u0430\u0447\u0430", value: String(nickname), inline: true });
    }
    if (detailText) {
      reportFields.push({ name: "\u0414\u0435\u0442\u0430\u043B\u0438", value: detailText.slice(0, 1024), inline: false });
    }
    reportFields.push(
      { name: "Username", value: String(discordUser?.username || nickname || who.discord_id), inline: true },
      { name: "TAG", value: `<@${who.discord_id}>`, inline: true },
      { name: "ID", value: String(who.discord_id), inline: true }
    );
    const reportEmbed = {
      title: "\u041E\u0442\u0447\u0435\u0442 \u043F\u043E \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u0443",
      color: 3049182,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      fields: reportFields
    };
    fd.append("payload_json", JSON.stringify({
      content: pings || void 0,
      embeds: [reportEmbed]
    }));
    files.forEach((f, i) => fd.append(`files[${i}]`, f, f.name));
    const up = await fetch(`${c.env.DISCORD_API_ENDPOINT}/channels/${channelId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` },
      body: fd
    });
    if (!up.ok) {
      return c.json({ error: "\u041D\u0435 \u0441\u043C\u043E\u0433 \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0441\u043A\u0440\u0438\u043D\u044B \u0432 Discord" }, 502);
    }
    const msg = await up.json();
    for (const a of msg.attachments || []) attachments.push(a.url);
    details.upload = { channel_id: channelId, message_id: msg.id };
  }
  const res = await c.env.DB.prepare(
    "INSERT INTO contracts (guild_id, discord_id, contract_type, nickname, price, status, details, screenshot_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    guildId,
    who.discord_id,
    contractType,
    nickname || who.discord_id,
    price ?? 0,
    "pending",
    JSON.stringify({ ...details, attachments }),
    attachments[0] || null
  ).run();
  const row = await c.env.DB.prepare("SELECT * FROM contracts WHERE id = ?").bind(res.meta.last_row_id).first();
  return c.json(row);
});
contracts.post("/:guildId/contracts/sync", async (c) => {
  const key = c.env.SYNC_SECRET;
  if (!key || c.req.header("Authorization") !== `Bearer ${key}`) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const guildId = c.req.param("guildId");
  const body = await c.req.json();
  if (!body.ts || !body.discord_id || !body.contract_type) {
    return c.json({ error: "Missing ts, discord_id or contract_type" }, 400);
  }
  const st = (body.status || "PENDING").toUpperCase();
  const status = st === "APPROVED" ? "approved" : st === "REJECTED" ? "rejected" : "pending";
  const nick = body.nickname || body.discord_id;
  const attachments = Array.isArray(body.attachments) ? body.attachments.filter((u) => typeof u === "string" && !!u.trim()) : typeof body.attachments === "string" ? body.attachments.split(/[\n,]/).map((u) => u.trim()).filter(Boolean) : [];
  const incomingDetails = body.details && typeof body.details === "object" ? body.details : null;
  const detailsJson = incomingDetails ? JSON.stringify({ ...incomingDetails, attachments }) : attachments.length ? JSON.stringify({ attachments }) : null;
  await c.env.DB.prepare(
    `INSERT INTO users (discord_id, guild_id, discord_username, static) VALUES (?, ?, ?, ?)
     ON CONFLICT(discord_id, guild_id) DO UPDATE SET
       discord_username = COALESCE(?, discord_username),
       static = COALESCE(?, static)`
  ).bind(
    body.discord_id,
    guildId,
    body.discord_username || null,
    body.static || null,
    body.discord_username || null,
    body.static || null
  ).run();
  const existing = await c.env.DB.prepare(
    "SELECT id FROM contracts WHERE guild_id = ? AND created_at = ? AND discord_id = ? AND contract_type = ?"
  ).bind(guildId, body.ts, body.discord_id, body.contract_type).first();
  if (existing) {
    const writeDetails = detailsJson ? 1 : 0;
    const writeShot = attachments.length ? 1 : 0;
    await c.env.DB.prepare(
      `UPDATE contracts SET price = ?, nickname = ?, status = ?,
        details = CASE WHEN ? = 1 THEN ? ELSE details END,
        screenshot_url = CASE WHEN ? = 1 THEN ? ELSE screenshot_url END,
        claimed_by = COALESCE(?, claimed_by), claimed_at = COALESCE(?, claimed_at),
        updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).bind(
      body.price ?? 0,
      nick,
      status,
      writeDetails,
      detailsJson,
      writeShot,
      attachments[0] || null,
      body.claimed_by || null,
      body.claimed_at || null,
      existing.id
    ).run();
    return c.json({ id: existing.id, updated: true });
  }
  const res = await c.env.DB.prepare(
    "INSERT INTO contracts (guild_id, discord_id, discord_username, contract_type, nickname, price, status, created_at, claimed_by, claimed_at, details, screenshot_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    guildId,
    body.discord_id,
    body.discord_username || null,
    body.contract_type,
    nick,
    body.price ?? 0,
    status,
    body.ts,
    body.claimed_by || null,
    body.claimed_at || null,
    detailsJson,
    attachments[0] || null
  ).run();
  return c.json({ id: res.meta.last_row_id, created: true });
});
contracts.get("/:guildId/contracts/claim-access", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await caller(c, c.env);
  if (!who) return c.json({ error: "Forbidden" }, 403);
  if (who.role !== "owner" && who.role !== "bot" && who.guild_id !== guildId) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const ids = await claimRoleIds(c.env, guildId);
  let roles = [];
  if (ids.length && c.env.DISCORD_BOT_TOKEN) {
    try {
      const r = await fetch(`${c.env.DISCORD_API_ENDPOINT}/guilds/${guildId}/roles`, {
        headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` }
      });
      if (r.ok) {
        const all = await r.json();
        roles = all.filter((role) => ids.includes(role.id)).map((role) => ({ id: role.id, name: role.name }));
      }
    } catch {
    }
  }
  return c.json({
    allowed: await canClaimContracts(c.env, who, guildId),
    role_ids: ids,
    roles: roles.length ? roles : ids.map((id) => ({ id, name: id }))
  });
});
contracts.get("/:guildId/contracts/manage-access", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await caller(c, c.env);
  return c.json({ allowed: !!(who && await canDeleteContracts(c.env, who, guildId)) });
});
contracts.get("/:guildId/contracts/stats", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await caller(c, c.env);
  if (!who) return c.json({ error: "Forbidden" }, 403);
  if (who.role !== "owner" && who.role !== "bot" && who.guild_id !== guildId) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const stats = await c.env.DB.prepare(`
    SELECT
      status,
      COUNT(*) as count
    FROM contracts
    WHERE guild_id = ? AND deleted_at IS NULL
    GROUP BY status
  `).bind(guildId).all();
  return c.json(stats.results);
});
contracts.get("/:guildId/contracts/:contractId", async (c) => {
  const guildId = c.req.param("guildId");
  const contractId = c.req.param("contractId");
  const who = await caller(c, c.env);
  if (!who) return c.json({ error: "Forbidden" }, 403);
  const contract = await c.env.DB.prepare(
    "SELECT * FROM contracts WHERE guild_id = ? AND id = ?"
  ).bind(guildId, contractId).first();
  if (!contract) {
    return c.json({ error: "Contract not found" }, 404);
  }
  const mayManage = await canManageBonuses(c.env, who, guildId);
  if (!["owner", "bot", "admin", "recruiter"].includes(who.role) && !mayManage) {
    if (contract.discord_id !== who.discord_id) return c.json({ error: "Forbidden" }, 403);
  } else if (who.role !== "owner" && who.role !== "bot" && who.guild_id !== guildId) {
    return c.json({ error: "Forbidden" }, 403);
  }
  return c.json(await withTaker(c.env, contract));
});
contracts.post("/:guildId/contracts/:contractId/claim", async (c) => {
  const guildId = c.req.param("guildId");
  const contractId = c.req.param("contractId");
  const who = await caller(c, c.env);
  if (!who || !who.discord_id) return c.json({ error: "Forbidden" }, 403);
  if (!await canClaimContracts(c.env, who, guildId)) {
    return c.json({ error: "\u0411\u0440\u0430\u0442\u044C \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u044B \u043C\u043E\u0436\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u043E\u043B\u044C \u0438\u0437 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043A \xAB\u0420\u043E\u043B\u0438\xBB" }, 403);
  }
  const row = await c.env.DB.prepare(
    "SELECT * FROM contracts WHERE id = ? AND guild_id = ?"
  ).bind(contractId, guildId).first();
  if (!row) return c.json({ error: "Contract not found" }, 404);
  if (row.status !== "pending") return c.json({ error: "\u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0443\u0436\u0435 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u043D" }, 409);
  if (row.claimed_by && row.claimed_by !== who.discord_id && who.role !== "owner" && who.role !== "bot") {
    return c.json({ error: "\u042D\u0442\u043E\u0442 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0443\u0436\u0435 \u0432\u0437\u044F\u043B \u0434\u0440\u0443\u0433\u043E\u0439. \u041F\u0435\u0440\u0435\u0445\u0432\u0430\u0442 \u2014 \u0442\u043E\u043B\u044C\u043A\u043E \u0443 \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430" }, 409);
  }
  await c.env.DB.prepare(
    "UPDATE contracts SET claimed_by = ?, claimed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).bind(who.discord_id, contractId).run();
  const updated = await c.env.DB.prepare("SELECT * FROM contracts WHERE id = ?").bind(contractId).first();
  return c.json(await withTaker(c.env, updated));
});
contracts.put("/:guildId/contracts/:contractId", async (c) => {
  const guildId = c.req.param("guildId");
  const contractId = c.req.param("contractId");
  const who = await caller(c, c.env);
  if (!who || who.role !== "owner" && who.role !== "bot") {
    if (who?.role !== "admin" || who?.guild_id !== guildId) {
      return c.json({ error: "Forbidden" }, 403);
    }
  }
  const data = await c.req.json();
  let row = null;
  if (data.status) {
    row = await c.env.DB.prepare(
      "SELECT * FROM contracts WHERE id = ? AND guild_id = ?"
    ).bind(contractId, guildId).first();
    if (!row) return c.json({ error: "Contract not found" }, 404);
    if (!row.claimed_by) {
      return c.json({ error: "\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u043E\u0437\u044C\u043C\u0438 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442" }, 409);
    }
    if (row.claimed_by !== who?.discord_id && who?.role !== "owner" && who?.role !== "bot") {
      return c.json({ error: "\u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u043C\u043E\u0436\u0435\u0442 \u0440\u0435\u0448\u0438\u0442\u044C \u0442\u043E\u043B\u044C\u043A\u043E \u0442\u043E\u0442, \u043A\u0442\u043E \u0435\u0433\u043E \u0432\u0437\u044F\u043B (\u0438\u043B\u0438 \u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446)" }, 403);
    }
  }
  const updates = [];
  const params = [];
  if (data.status) {
    const st = String(data.status).toLowerCase();
    if (!["pending", "approved", "rejected", "completed"].includes(st)) {
      return c.json({ error: "Invalid status" }, 400);
    }
    updates.push("status = ?");
    params.push(st);
  }
  if (data.admin_notes !== void 0) {
    updates.push("admin_notes = ?");
    params.push(data.admin_notes);
  }
  if (String(data.status || "").toLowerCase() === "rejected" && (data.reason || data.admin_notes)) {
    updates.push("reject_reason = ?");
    params.push(String(data.reason || data.admin_notes).slice(0, 1e3));
  }
  if (updates.length === 0) {
    return c.json({ error: "No fields to update" }, 400);
  }
  updates.push("updated_at = CURRENT_TIMESTAMP");
  params.push(guildId, contractId);
  await c.env.DB.prepare(
    `UPDATE contracts SET ${updates.join(", ")} WHERE guild_id = ? AND id = ?`
  ).bind(...params).run();
  const newStatus = String(data.status || "").toLowerCase();
  if ((newStatus === "approved" || newStatus === "rejected") && row && row.status !== newStatus) {
    const action = newStatus === "approved" ? "contract_approve" : "contract_reject";
    const reason = String(data.reason || data.admin_notes || row.reject_reason || "").trim();
    const actor = actorLabel(who);
    await writeActionLog(c.env, guildId, {
      action,
      entity_type: "contract",
      entity_id: contractId,
      actor_discord_id: who?.discord_id,
      reason: newStatus === "rejected" ? reason : null,
      details: {
        discord_id: row.discord_id,
        contract_type: row.contract_type,
        price: row.price,
        claimed_by: row.claimed_by
      }
    });
    await postLogEmbed(c.env, guildId, {
      title: newStatus === "approved" ? "\u2705 \u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u043F\u0440\u0438\u043D\u044F\u0442 (\u0441\u0430\u0439\u0442)" : "\u274C \u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u043E\u0442\u043A\u043B\u043E\u043D\u0451\u043D (\u0441\u0430\u0439\u0442)",
      color: newStatus === "approved" ? 3066993 : 15158332,
      fields: [
        { name: "\u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442", value: `#${contractId} \u2022 ${row.contract_type || "\u2014"}`, inline: true },
        { name: "\u0421\u0442\u0430\u0442\u0443\u0441", value: newStatus, inline: true },
        { name: "\u0421\u0443\u043C\u043C\u0430", value: String(row.price ?? 0), inline: true },
        { name: "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C", value: row.discord_id ? `<@${row.discord_id}>` : "\u2014", inline: false },
        { name: "\u0420\u0435\u0448\u0438\u043B", value: actor, inline: false },
        ...newStatus === "rejected" ? [{ name: "\u041F\u0440\u0438\u0447\u0438\u043D\u0430", value: clip(reason || "\u2014"), inline: false }] : []
      ]
    }, "contract");
  }
  return c.json({ message: "Contract updated" });
});
contracts.delete("/:guildId/contracts/:contractId", async (c) => {
  const guildId = c.req.param("guildId");
  const contractId = c.req.param("contractId");
  const who = await caller(c, c.env);
  if (!await canDeleteContracts(c.env, who, guildId)) {
    return c.json({ error: "\u0423\u0434\u0430\u043B\u044F\u0442\u044C \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u044B \u043C\u043E\u0436\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0440\u043E\u043B\u044C \xAB\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u043F\u0440\u0435\u043C\u0438\u044F\u043C\u0438 \u0438 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u0430\u043C\u0438\xBB (\u0438\u043B\u0438 \u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446)" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const reason = String(body.reason || "").trim();
  if (!reason) return c.json({ error: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043F\u0440\u0438\u0447\u0438\u043D\u0443 \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u044F" }, 400);
  const row = await c.env.DB.prepare(
    "SELECT * FROM contracts WHERE guild_id = ? AND id = ? AND deleted_at IS NULL"
  ).bind(guildId, contractId).first();
  if (!row) return c.json({ error: "Contract not found" }, 404);
  await c.env.DB.prepare(
    `UPDATE contracts SET deleted_at = CURRENT_TIMESTAMP, delete_reason = ?, updated_at = CURRENT_TIMESTAMP
     WHERE guild_id = ? AND id = ?`
  ).bind(reason.slice(0, 1e3), guildId, contractId).run();
  await c.env.DB.prepare(
    `UPDATE promotion_credits SET voided = 1, voided_reason = ?
     WHERE guild_id = ? AND contract_id = ? AND COALESCE(voided, 0) = 0`
  ).bind(`\u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0443\u0434\u0430\u043B\u0451\u043D: ${reason}`.slice(0, 1e3), guildId, contractId).run();
  const actor = actorLabel(who);
  await writeActionLog(c.env, guildId, {
    action: "contract_delete",
    entity_type: "contract",
    entity_id: contractId,
    actor_discord_id: who?.discord_id,
    reason,
    details: {
      discord_id: row.discord_id,
      contract_type: row.contract_type,
      price: row.price,
      status: row.status,
      claimed_by: row.claimed_by
    }
  });
  await postLogEmbed(c.env, guildId, {
    title: "\u{1F5D1}\uFE0F \u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0443\u0434\u0430\u043B\u0451\u043D (\u0441\u0430\u0439\u0442)",
    color: 15158332,
    fields: [
      { name: "\u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442", value: `#${contractId} \u2022 ${row.contract_type || "\u2014"}`, inline: true },
      { name: "\u0421\u0442\u0430\u0442\u0443\u0441", value: String(row.status || "\u2014"), inline: true },
      { name: "\u0421\u0443\u043C\u043C\u0430", value: String(row.price ?? 0), inline: true },
      { name: "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C", value: row.discord_id ? `<@${row.discord_id}>` : "\u2014", inline: false },
      { name: "\u0423\u0434\u0430\u043B\u0438\u043B", value: actor, inline: false },
      { name: "\u041F\u0440\u0438\u0447\u0438\u043D\u0430", value: clip(reason), inline: false }
    ]
  }, "contract_delete");
  return c.json({ message: "Contract deleted", reason });
});
var contractsRoutes = contracts;

// workers/api/src/routes/users.ts
var users = new Hono2();
users.post("/:guildId/users/sync", async (c) => {
  const key = c.env.SYNC_SECRET;
  const token = (c.req.header("Authorization") || "").substring(7);
  if (!key || token !== key) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const guildId = c.req.param("guildId");
  const body = await c.req.json();
  const list = (body.users || []).filter((u) => u.discord_id).slice(0, 2e3);
  if (list.length === 0) return c.json({ updated: 0 });
  const batch = list.map(
    (u) => c.env.DB.prepare(
      `INSERT INTO users
        (discord_id, guild_id, static, current_rank_id, family_total, tuning_total, surname_changed)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(discord_id, guild_id) DO UPDATE SET
         static = COALESCE(?, static),
         current_rank_id = COALESCE(?, current_rank_id),
         family_total = COALESCE(?, family_total),
         tuning_total = COALESCE(?, tuning_total),
         surname_changed = COALESCE(?, surname_changed)`
    ).bind(
      u.discord_id,
      guildId,
      u.static || null,
      u.current_rank_id ?? null,
      u.family_total ?? 0,
      u.tuning_total ?? 0,
      u.surname_changed ?? 0,
      u.static || null,
      u.current_rank_id ?? null,
      u.family_total ?? null,
      u.tuning_total ?? null,
      u.surname_changed ?? null
    )
  );
  for (let i = 0; i < batch.length; i += 100) {
    await c.env.DB.batch(batch.slice(i, i + 100));
  }
  return c.json({ updated: list.length });
});
users.put("/:guildId/users/me", async (c) => {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const payload = await verifyToken(header.substring(7), c.env.SECRET_KEY);
  if (!payload?.discord_id) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const guildId = c.req.param("guildId");
  if (payload.user_type !== "owner" && payload.guild_id !== guildId) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const body = await c.req.json();
  const st = String(body.static || "").trim().slice(0, 32);
  await c.env.DB.prepare(
    `INSERT INTO users (discord_id, guild_id, static) VALUES (?, ?, ?)
     ON CONFLICT(discord_id, guild_id) DO UPDATE SET static = ?`
  ).bind(payload.discord_id, guildId, st || null, st || null).run();
  return c.json({ static: st || null });
});
users.get("/:guildId/users/me", async (c) => {
  const guildId = c.req.param("guildId");
  const authHeader = c.req.header("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return c.json({ error: "Missing authorization" }, 401);
  }
  return c.json({ message: "Not implemented" }, 501);
});
users.get("/:guildId/users/:discordId", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await requireAuth(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const discordId = c.req.param("discordId");
  const user = await c.env.DB.prepare(
    "SELECT * FROM users WHERE discord_id = ? AND guild_id = ?"
  ).bind(discordId, guildId).first();
  if (!user) {
    return c.json({ error: "User not found" }, 404);
  }
  return c.json(user);
});
users.get("/:guildId/users/", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await requireAuth(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const result = await c.env.DB.prepare(
    "SELECT * FROM users WHERE guild_id = ? ORDER BY created_at DESC"
  ).bind(guildId).all();
  return c.json(result.results);
});
var usersRoutes = users;

// workers/api/src/routes/permissions.ts
var permissions = new Hono2();
async function getCaller(c, env) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.substring(7);
  if (env.SYNC_SECRET && token === env.SYNC_SECRET) {
    return { role: "bot", isBot: true };
  }
  const payload = await verifyToken(token, env.SECRET_KEY);
  if (!payload) return null;
  return { role: payload.role, guild_id: payload.guild_id, isBot: false };
}
function canAssign(callerRole, targetRole) {
  if (callerRole === "owner" || callerRole === "bot") return true;
  if (callerRole === "admin") return targetRole === "recruiter" || targetRole === "user";
  return false;
}
permissions.get("/:guildId/permissions", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await requireAuth(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const result = await c.env.DB.prepare(
    "SELECT * FROM permissions WHERE guild_id = ? ORDER BY role DESC"
  ).bind(guildId).all();
  return c.json({ permissions: result.results });
});
permissions.post("/:guildId/permissions", async (c) => {
  const caller3 = await getCaller(c, c.env);
  if (!caller3) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const guildId = c.req.param("guildId");
  const { discord_id, role, granted_by } = await c.req.json();
  if (!discord_id || !["owner", "admin", "recruiter", "user"].includes(role)) {
    return c.json({ error: "Invalid discord_id or role" }, 400);
  }
  if (!caller3.isBot && caller3.role !== "owner" && caller3.guild_id !== guildId) {
    return c.json({ error: "Not an admin of this guild" }, 403);
  }
  if (!canAssign(caller3.role, role)) {
    return c.json({ error: "Only owner can assign this role" }, 403);
  }
  let granter = granted_by || null;
  const token = (c.req.header("Authorization") || "").substring(7);
  if (c.env.SYNC_SECRET && token === c.env.SYNC_SECRET) {
    granter = granted_by || "discord-sync";
  } else {
    const payload = await verifyToken(token, c.env.SECRET_KEY);
    granter = granted_by || payload?.discord_id || payload?.email || null;
  }
  await c.env.DB.prepare(
    `INSERT INTO permissions (discord_id, guild_id, role, assigned_by)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(discord_id, guild_id) DO UPDATE SET role = ?, assigned_by = ?`
  ).bind(discord_id, guildId, role, granter, role, granter).run();
  return c.json({ message: "Permission assigned" });
});
permissions.delete("/:guildId/permissions/:discordId", async (c) => {
  const caller3 = await getCaller(c, c.env);
  if (!caller3) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const guildId = c.req.param("guildId");
  const discordId = c.req.param("discordId");
  const onlySynced = c.req.query("only_synced") === "1";
  const target = await c.env.DB.prepare(
    "SELECT role FROM permissions WHERE discord_id = ? AND guild_id = ?"
  ).bind(discordId, guildId).first();
  if (!onlySynced) {
    if (!caller3.isBot && caller3.role !== "owner" && caller3.guild_id !== guildId) {
      return c.json({ error: "Not an admin of this guild" }, 403);
    }
    const targetRole = target?.role || "user";
    if (!canAssign(caller3.role, targetRole)) {
      return c.json({ error: "Only owner can remove this role" }, 403);
    }
  }
  if (onlySynced) {
    await c.env.DB.prepare(
      "DELETE FROM permissions WHERE discord_id = ? AND guild_id = ? AND assigned_by = 'discord-sync'"
    ).bind(discordId, guildId).run();
  } else {
    await c.env.DB.prepare(
      "DELETE FROM permissions WHERE discord_id = ? AND guild_id = ?"
    ).bind(discordId, guildId).run();
  }
  return c.json({ message: "Permission removed" });
});
permissions.get("/:guildId/permissions/me", async (c) => {
  const guildId = c.req.param("guildId");
  const authHeader = c.req.header("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return c.json({ error: "Missing authorization" }, 401);
  }
  return c.json({ message: "Not implemented" }, 501);
});
var permissionsRoutes = permissions;

// workers/api/src/routes/logs.ts
var logs = new Hono2();
logs.get("/:guildId/bot-logs", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await requireAuth(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const limit = Math.min(parseInt(c.req.query("limit") || "100", 10) || 100, 500);
  const result = await c.env.DB.prepare(
    "SELECT * FROM bot_logs WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?"
  ).bind(guildId, limit).all();
  return c.json({ logs: result.results });
});
logs.get("/:guildId/action-logs", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await getAuth(c, c.env);
  if (!who || !await canManageBonuses(c.env, who, guildId)) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const limit = Math.min(parseInt(c.req.query("limit") || "100", 10) || 100, 500);
  const result = await c.env.DB.prepare(
    "SELECT * FROM action_logs WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?"
  ).bind(guildId, limit).all();
  return c.json({ logs: result.results });
});
logs.post("/:guildId/bot-logs", async (c) => {
  const key = c.env.SYNC_SECRET;
  const token = (c.req.header("Authorization") || "").substring(7);
  if (!key || token !== key) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const guildId = c.req.param("guildId");
  const { level, source, message: message2 } = await c.req.json();
  if (!message2) {
    return c.json({ error: "Missing message" }, 400);
  }
  await c.env.DB.prepare(
    "INSERT INTO bot_logs (guild_id, level, source, message) VALUES (?, ?, ?, ?)"
  ).bind(guildId, level || "error", source || null, message2).run();
  return c.json({ message: "Logged" });
});
var logsRoutes = logs;

// workers/api/src/routes/sync.ts
var sync = new Hono2();
function checkKey(c, env) {
  const key = env.SYNC_SECRET;
  const token = (c.req.header("Authorization") || "").substring(7);
  return !!key && token === key;
}
function mapStatus(s, extra = {}) {
  const v = (s || "PENDING").toUpperCase();
  if (v === "APPROVED" || v === "ACCEPTED") return "approved";
  if (v === "REJECTED") return "rejected";
  if (extra[v]) return extra[v];
  return "pending";
}
sync.post("/:guildId/applications/sync", async (c) => {
  if (!checkKey(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const guildId = c.req.param("guildId");
  const body = await c.req.json();
  if (!body.external_id || !body.discord_id) {
    return c.json({ error: "Missing external_id or discord_id" }, 400);
  }
  const status = mapStatus(body.status, { CLAIMED: "pending", NEW: "pending", TAKEN: "pending" });
  const kick = body.kick_result ? {
    result: String(body.kick_result).slice(0, 64),
    detail: body.kick_detail ? String(body.kick_detail).slice(0, 1e3) : null,
    at: body.kick_attempted_at || (/* @__PURE__ */ new Date()).toISOString()
  } : null;
  const existing = await c.env.DB.prepare(
    "SELECT * FROM applications WHERE external_id = ?"
  ).bind(body.external_id).first();
  if (existing) {
    await c.env.DB.prepare(
      `UPDATE applications SET status = ?, admin_notes = ?,
        claimed_by = COALESCE(?, claimed_by), decided_by = COALESCE(?, decided_by),
        thread_id = COALESCE(?, thread_id),
        log_channel_id = COALESCE(?, log_channel_id),
        log_message_id = COALESCE(?, log_message_id),
        answers = COALESCE(?, answers),
        kick_result = COALESCE(?, kick_result),
        kick_detail = COALESCE(?, kick_detail),
        kick_attempted_at = COALESCE(?, kick_attempted_at),
        updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).bind(
      status,
      body.reason || existing.admin_notes,
      body.claimed_by || null,
      body.decided_by || null,
      body.thread_id || null,
      body.log_channel_id || null,
      body.log_message_id || null,
      body.answers ? JSON.stringify(body.answers) : null,
      kick?.result || null,
      kick?.detail || null,
      kick?.at || null,
      existing.id
    ).run();
    if (existing.status !== status && (status === "approved" || status === "rejected")) {
      await writeActionLog(c.env, guildId, {
        action: status === "approved" ? "application_approved" : "application_rejected",
        entity_type: "application",
        entity_id: body.external_id || String(existing.id),
        actor_discord_id: body.decided_by || null,
        reason: body.reason || null,
        details: { source: "discord_bot" }
      });
    }
    if (kick && !existing.kick_result) {
      await writeActionLog(c.env, guildId, {
        action: "application_kick",
        entity_type: "application",
        entity_id: body.external_id || String(existing.id),
        actor_discord_id: body.decided_by || null,
        reason: kick.result,
        details: { detail: kick.detail, attempted_at: kick.at }
      });
    }
    return c.json({ id: existing.id, updated: true });
  }
  const res = await c.env.DB.prepare(
    `INSERT INTO applications
      (external_id, guild_id, discord_id, status, admin_notes, claimed_by, decided_by,
       thread_id, log_channel_id, log_message_id, answers,
       kick_result, kick_detail, kick_attempted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    body.external_id,
    guildId,
    body.discord_id,
    status,
    body.reason || null,
    body.claimed_by || null,
    body.decided_by || null,
    body.thread_id || null,
    body.log_channel_id || null,
    body.log_message_id || null,
    body.answers ? JSON.stringify(body.answers) : null,
    kick?.result || null,
    kick?.detail || null,
    kick?.at || null
  ).run();
  if (kick) {
    await writeActionLog(c.env, guildId, {
      action: "application_kick",
      entity_type: "application",
      entity_id: body.external_id || String(res.meta.last_row_id),
      actor_discord_id: body.decided_by || null,
      reason: kick.result,
      details: { detail: kick.detail, attempted_at: kick.at }
    });
  }
  return c.json({ id: res.meta.last_row_id, created: true });
});
sync.post("/:guildId/bonus-reports/sync", async (c) => {
  if (!checkKey(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const guildId = c.req.param("guildId");
  const body = await c.req.json();
  if (!body.external_id || !body.discord_id) {
    return c.json({ error: "Missing external_id or discord_id" }, 400);
  }
  const status = mapStatus(body.status, { NEW: "pending", TAKEN: "pending" });
  let weekStart = (body.week_start || "").trim() || null;
  let weekEnd = (body.week_end || "").trim() || null;
  if ((!weekStart || !weekEnd) && (body.reason || "").includes("..")) {
    const [ws, we] = body.reason.split("..");
    if (/^\d{4}-\d{2}-\d{2}$/.test((ws || "").trim())) weekStart = ws.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test((we || "").trim())) weekEnd = we.trim();
  }
  const contractsJson = body.contracts_json || "[]";
  let existing = null;
  if (body.external_id.startsWith("site:")) {
    existing = await c.env.DB.prepare(
      "SELECT id FROM bonus_reports WHERE id = ?"
    ).bind(Number(body.external_id.slice(5)) || -1).first();
  } else {
    existing = await c.env.DB.prepare(
      "SELECT id FROM bonus_reports WHERE external_id = ?"
    ).bind(body.external_id).first();
  }
  if (existing) {
    await c.env.DB.prepare(
      `UPDATE bonus_reports SET amount = ?, status = ?, reason = ?,
        week_start = COALESCE(?, week_start), week_end = COALESCE(?, week_end),
        contracts_json = COALESCE(?, contracts_json),
        updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).bind(body.amount ?? 0, status, body.reason || null, weekStart, weekEnd, contractsJson, existing.id).run();
    return c.json({ id: existing.id, updated: true });
  }
  const res = await c.env.DB.prepare(
    `INSERT INTO bonus_reports (external_id, guild_id, reporter_discord_id, recipient_discord_id, recipient_nickname, bonus_type, amount, status, reason, week_start, week_end, contracts_json)
     VALUES (?, ?, ?, ?, ?, 'weekly', ?, ?, ?, ?, ?, ?)`
  ).bind(body.external_id, guildId, body.discord_id, body.discord_id, body.discord_id, body.amount ?? 0, status, body.reason || null, weekStart, weekEnd, contractsJson).run();
  return c.json({ id: res.meta.last_row_id, created: true });
});
sync.post("/:guildId/promotion-reports/sync", async (c) => {
  if (!checkKey(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const guildId = c.req.param("guildId");
  const body = await c.req.json();
  if (!body.external_id || !body.discord_id) {
    return c.json({ error: "Missing external_id or discord_id" }, 400);
  }
  const status = mapStatus(body.status, { NEW: "pending", TAKEN: "pending" });
  const toInt = (v) => {
    if (v === null || v === void 0 || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const existing = await c.env.DB.prepare(
    "SELECT id FROM promotion_reports WHERE external_id = ?"
  ).bind(body.external_id).first();
  if (existing) {
    await c.env.DB.prepare(
      `UPDATE promotion_reports SET status = ?, reason = ?, from_rank_id = COALESCE(?, from_rank_id),
        to_rank_id = COALESCE(?, to_rank_id), system_type = COALESCE(?, system_type),
        taken_by = COALESCE(?, taken_by), reviewed_by = COALESCE(?, reviewed_by),
        reviewed_at = COALESCE(?, reviewed_at),
        have_family = COALESCE(?, have_family), need_family = COALESCE(?, need_family),
        have_personal = COALESCE(?, have_personal), need_personal = COALESCE(?, need_personal),
        contracts_json = COALESCE(?, contracts_json), pending_bot_sync = 0,
        updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).bind(
      status,
      body.reason || null,
      toInt(body.from_rank_id),
      toInt(body.to_rank_id),
      body.system_type || null,
      body.taken_by || null,
      body.reviewed_by || null,
      body.reviewed_at || null,
      body.have_family ?? null,
      body.need_family ?? null,
      body.have_personal ?? null,
      body.need_personal ?? null,
      body.contracts_json || null,
      existing.id
    ).run();
    return c.json({ id: existing.id, updated: true });
  }
  const res = await c.env.DB.prepare(
    `INSERT INTO promotion_reports
      (external_id, guild_id, discord_id, from_rank, to_rank, from_rank_id, to_rank_id,
       system_type, status, reason, taken_by, reviewed_by, reviewed_at,
       have_family, need_family, have_personal, need_personal, contracts_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    body.external_id,
    guildId,
    body.discord_id,
    body.from_rank || null,
    body.to_rank || null,
    toInt(body.from_rank_id),
    toInt(body.to_rank_id),
    body.system_type || "main",
    status,
    body.reason || null,
    body.taken_by || null,
    body.reviewed_by || null,
    body.reviewed_at || null,
    body.have_family ?? 0,
    body.need_family ?? 0,
    body.have_personal ?? 0,
    body.need_personal ?? 0,
    body.contracts_json || null
  ).run();
  return c.json({ id: res.meta.last_row_id, created: true });
});
sync.post("/:guildId/promo-credits/sync", async (c) => {
  if (!checkKey(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const guildId = c.req.param("guildId");
  const body = await c.req.json();
  const list = (body.credits || []).filter((x) => x?.discord_id).slice(0, 500);
  if (!list.length) return c.json({ updated: 0 });
  const batch = list.map((x) => c.env.DB.prepare(
    `INSERT INTO promotion_credits
      (guild_id, discord_id, external_id, credit_day, credit_kind, contract_type,
       contract_id, voided, voided_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(guild_id, contract_id, credit_kind) DO UPDATE SET
       voided = excluded.voided, voided_reason = excluded.voided_reason,
       credit_day = excluded.credit_day, contract_type = excluded.contract_type`
  ).bind(
    guildId,
    x.discord_id,
    x.id == null ? null : String(x.id),
    x.credit_day,
    x.credit_kind,
    x.contract_type,
    x.contract_id ?? null,
    x.voided ? 1 : 0,
    x.voided_reason || null,
    x.created_at || null
  ));
  for (let i = 0; i < batch.length; i += 100) {
    await c.env.DB.batch(batch.slice(i, i + 100));
  }
  return c.json({ updated: list.length });
});
sync.post("/:guildId/applications-messages/sync", async (c) => {
  if (!checkKey(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const guildId = c.req.param("guildId");
  const body = await c.req.json();
  const content = (body.content || "").trim().slice(0, 2e3);
  if (!body.external_id || !body.author_discord_id || !content) {
    return c.json({ error: "Missing fields" }, 400);
  }
  const app2 = await c.env.DB.prepare(
    "SELECT * FROM applications WHERE external_id = ? AND guild_id = ?"
  ).bind(body.external_id, guildId).first();
  if (!app2) return c.json({ error: "Application not found" }, 404);
  const author = body.author_discord_id;
  const privileged = await c.env.DB.prepare(
    "SELECT role FROM permissions WHERE guild_id = ? AND discord_id = ? AND role = 'owner'"
  ).bind(guildId, author).first();
  if (author !== app2.discord_id && author !== app2.claimed_by && !privileged) {
    return c.json({ error: "Only taker or candidate may write" }, 403);
  }
  const res = await c.env.DB.prepare(
    "INSERT INTO application_messages (application_id, author_discord_id, content, from_site, delivered_to_discord, delivered_to_site) VALUES (?, ?, ?, 0, 1, 1)"
  ).bind(app2.id, author, content).run();
  return c.json({ id: res.meta.last_row_id });
});
var syncRoutes = sync;

// workers/api/src/routes/applications.ts
var apps = new Hono2();
async function me(c, env) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const payload = await verifyToken(header.substring(7), env.SECRET_KEY);
  if (!payload) return null;
  return payload;
}
function isBot(c, env) {
  const token = (c.req.header("Authorization") || "").substring(7);
  return !!env.SYNC_SECRET && token === env.SYNC_SECRET;
}
var RANK = { user: 1, recruiter: 2, admin: 3, owner: 4 };
function roleOf(u) {
  if (!u) return "";
  if (u.user_type === "owner") return "owner";
  return u.role || "user";
}
apps.get("/applications/available-guilds", async (c) => {
  const u = await me(c, c.env);
  if (!u || !u.discord_id || u.user_type === "stranger") {
    return c.json({ error: "\u041D\u0443\u0436\u0435\u043D Discord-\u0432\u0445\u043E\u0434" }, 403);
  }
  const guildRows = await c.env.DB.prepare(
    "SELECT guild_id, guild_name AS name FROM guilds WHERE is_active = 1 ORDER BY joined_at ASC"
  ).all();
  const result = [];
  for (const g of guildRows.results) {
    const headers = { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` };
    let memberOk = false;
    try {
      const mr = await fetch(
        `${c.env.DISCORD_API_ENDPOINT}/guilds/${g.guild_id}/members/${u.discord_id}`,
        { headers }
      );
      memberOk = mr.ok;
    } catch {
    }
    if (!memberOk) continue;
    let name = g.name;
    let icon = null;
    try {
      const gr = await fetch(`${c.env.DISCORD_API_ENDPOINT}/guilds/${g.guild_id}`, { headers });
      if (gr.ok) {
        const gj = await gr.json();
        name = gj.name || name;
        icon = gj.icon ? `https://cdn.discordapp.com/icons/${g.guild_id}/${gj.icon}.png?size=64` : null;
      }
    } catch {
    }
    let channels = [];
    try {
      const cr = await fetch(`${c.env.DISCORD_API_ENDPOINT}/guilds/${g.guild_id}/channels`, { headers });
      if (cr.ok) {
        const raw2 = await cr.json();
        channels = raw2.filter((ch) => ch.type === 0 || ch.type === 5).map((ch) => ({ id: ch.id, name: ch.name }));
      }
    } catch {
    }
    let familyChannelIds = [];
    try {
      const pr = await c.env.DB.prepare(
        "SELECT channel_id FROM panel_tasks WHERE guild_id = ? AND panel_type = 'family' AND status = 'done'"
      ).bind(g.guild_id).all();
      familyChannelIds = pr.results.map((r) => r.channel_id);
    } catch {
    }
    result.push({
      id: g.guild_id,
      name,
      icon_url: icon,
      channels,
      family_channel_ids: familyChannelIds
    });
  }
  return c.json({ guilds: result });
});
async function enrich(env, discordId) {
  if (!discordId) return { id: null, username: null, avatar: null };
  try {
    const resp = await fetch(`${env.DISCORD_API_ENDPOINT}/users/${discordId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }
    });
    if (!resp.ok) throw new Error("discord api");
    const u = await resp.json();
    const avatar = u.avatar ? `https://cdn.discordapp.com/avatars/${discordId}/${u.avatar}.png?size=128` : null;
    const username = u.discriminator && u.discriminator !== "0" ? `${u.username}#${u.discriminator}` : u.username;
    return { id: discordId, username, avatar };
  } catch {
    return { id: discordId, username: null, avatar: null };
  }
}
async function withPeople(env, row) {
  const [applicant, taker] = await Promise.all([
    enrich(env, row.discord_id),
    enrich(env, row.claimed_by)
  ]);
  return { ...row, applicant, taker };
}
apps.get("/:guildId/applications", async (c) => {
  const guildId = c.req.param("guildId");
  const u = await me(c, c.env);
  const role = roleOf(u);
  if (!u) return c.json({ error: "Forbidden" }, 403);
  const status = c.req.query("status");
  let query = "SELECT * FROM applications WHERE guild_id = ? AND deleted_at IS NULL";
  const params = [guildId];
  if (RANK[role] < RANK.recruiter) {
    if (!u.discord_id) return c.json({ error: "Forbidden" }, 403);
    query += " AND discord_id = ?";
    params.push(u.discord_id);
  } else if (role !== "owner" && u.guild_id !== guildId) {
    return c.json({ error: "Forbidden" }, 403);
  }
  if (status) {
    query += " AND status = ?";
    params.push(status);
  }
  query += " ORDER BY created_at DESC LIMIT 200";
  const result = await c.env.DB.prepare(query).bind(...params).all();
  const items = await Promise.all(result.results.map((r) => withPeople(c.env, r)));
  return c.json({ applications: items });
});
apps.get("/:guildId/applications/open", async (c) => {
  if (!isBot(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const guildId = c.req.param("guildId");
  const discordId = c.req.query("discord_id");
  if (!discordId) return c.json({ error: "Missing discord_id" }, 400);
  const row = await c.env.DB.prepare(
    "SELECT id, status, created_at FROM applications WHERE guild_id = ? AND discord_id = ? AND status = 'pending' AND deleted_at IS NULL LIMIT 1"
  ).bind(guildId, discordId).first();
  return c.json({ open: row || null });
});
apps.get("/:guildId/applications/:id", async (c) => {
  const guildId = c.req.param("guildId");
  const id = c.req.param("id");
  const u = await me(c, c.env);
  if (!u) return c.json({ error: "Forbidden" }, 403);
  const row = await c.env.DB.prepare(
    "SELECT * FROM applications WHERE id = ? AND guild_id = ? AND deleted_at IS NULL"
  ).bind(id, guildId).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  const role = roleOf(u);
  const isStaff4 = RANK[role] >= RANK.recruiter && (role === "owner" || u.guild_id === guildId);
  const isApplicant = u.discord_id === row.discord_id;
  if (!isStaff4 && !isApplicant) return c.json({ error: "Forbidden" }, 403);
  return c.json(await withPeople(c.env, row));
});
async function checkApplicant(env, guildId, discordId) {
  const member = await env.DB.prepare(
    "SELECT 1 FROM users WHERE discord_id = ? AND guild_id = ? UNION SELECT 1 FROM permissions WHERE discord_id = ? AND guild_id = ? LIMIT 1"
  ).bind(discordId, guildId, discordId, guildId).first();
  let memberOk = !!member;
  if (!memberOk && env.DISCORD_BOT_TOKEN) {
    try {
      const mr = await fetch(
        `${env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${discordId}`,
        { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } }
      );
      memberOk = mr.ok;
    } catch {
    }
  }
  if (!memberOk) return "\u041F\u043E\u0434\u0430\u0432\u0430\u0442\u044C \u0437\u0430\u044F\u0432\u043A\u0443 \u043C\u043E\u0433\u0443\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438 \u0441\u0435\u0440\u0432\u0435\u0440\u0430";
  const famRow = await env.DB.prepare(
    "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = 'family_member_role_ids'"
  ).bind(guildId).first();
  let firstRaw = (await env.DB.prepare(
    "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = 'first_rank_role_ids'"
  ).bind(guildId).first())?.setting_value || "";
  if (!firstRaw.trim()) {
    const rankRow = await env.DB.prepare(
      "SELECT role_id FROM ranks WHERE guild_id = ? AND sort_order = 1 LIMIT 1"
    ).bind(guildId).first();
    firstRaw = rankRow ? String(rankRow.role_id) : "";
  }
  const famIds = [
    ...(famRow?.setting_value || "").split(","),
    ...firstRaw.split(",")
  ].map((s) => s.trim()).filter(Boolean);
  if (famIds.length === 0) return null;
  try {
    const resp = await fetch(`${env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${discordId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    if ((data.roles || []).some((r) => famIds.includes(r))) {
      return "\u0422\u044B \u0443\u0436\u0435 \u0441\u043E\u0441\u0442\u043E\u0438\u0448\u044C \u0432 \u0441\u0435\u043C\u044C\u0435";
    }
  } catch {
    return null;
  }
  return null;
}
apps.post("/:guildId/applications", async (c) => {
  const guildId = c.req.param("guildId");
  const u = await me(c, c.env);
  if (!u) return c.json({ error: "\u0421\u0435\u0441\u0441\u0438\u044F \u0438\u0441\u0442\u0435\u043A\u043B\u0430, \u0432\u043E\u0439\u0434\u0438 \u0437\u0430\u043D\u043E\u0432\u043E" }, 401);
  if (!u.discord_id) return c.json({ error: "\u041F\u043E\u0434\u0430\u0447\u0430 \u0442\u043E\u043B\u044C\u043A\u043E \u0447\u0435\u0440\u0435\u0437 Discord-\u0432\u0445\u043E\u0434" }, 403);
  if (u.user_type !== "owner") {
    const block = await checkApplicant(c.env, guildId, u.discord_id);
    if (block) return c.json({ error: block }, 403);
    const accepted = await c.env.DB.prepare(
      "SELECT id FROM applications WHERE guild_id = ? AND discord_id = ? AND status = 'approved' AND deleted_at IS NULL LIMIT 1"
    ).bind(guildId, u.discord_id).first();
    if (accepted) return c.json({ error: "\u0422\u0432\u043E\u044F \u0437\u0430\u044F\u0432\u043A\u0430 \u0443\u0436\u0435 \u043F\u0440\u0438\u043D\u044F\u0442\u0430 - \u0442\u044B \u0432 \u0441\u0435\u043C\u044C\u0435" }, 403);
  }
  const body = await c.req.json();
  const answers = body.answers || {};
  let targetChannelId = null;
  if (body.channel_id && /^\d{10,20}$/.test(body.channel_id)) {
    try {
      const cr = await fetch(`${c.env.DISCORD_API_ENDPOINT}/channels/${body.channel_id}`, {
        headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` }
      });
      if (cr.ok) {
        const ch = await cr.json();
        if (ch.guild_id === guildId && (ch.type === 0 || ch.type === 5)) targetChannelId = ch.id;
      }
    } catch {
    }
  }
  const srow = await c.env.DB.prepare(
    "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = 'application_questions'"
  ).bind(guildId).first();
  let questions = [
    { id: "nickname", label: "\u0418\u0433\u0440\u043E\u0432\u043E\u0439 \u043D\u0438\u043A\u043D\u0435\u0439\u043C", required: true },
    { id: "age", label: "\u0412\u043E\u0437\u0440\u0430\u0441\u0442", required: true },
    { id: "experience", label: "\u041E\u043F\u044B\u0442 \u0432 \u0438\u0433\u0440\u0435", required: true },
    { id: "reason", label: "\u041F\u043E\u0447\u0435\u043C\u0443 \u0445\u043E\u0442\u0438\u0442\u0435 \u0432\u0441\u0442\u0443\u043F\u0438\u0442\u044C", required: true, min: 20 }
  ];
  if (srow?.setting_value) {
    try {
      const parsed = JSON.parse(srow.setting_value);
      if (Array.isArray(parsed) && parsed.length > 0) questions = parsed;
    } catch {
    }
  }
  for (const q of questions) {
    const v = (answers[q.id] || "").trim();
    if (q.required && !v) return c.json({ error: `\u0417\u0430\u043F\u043E\u043B\u043D\u0438: ${q.label}` }, 400);
    if (q.min && v.length < q.min) return c.json({ error: `"${q.label}" \u043C\u0438\u043D\u0438\u043C\u0443\u043C ${q.min} \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432` }, 400);
  }
  const open = await c.env.DB.prepare(
    "SELECT id FROM applications WHERE guild_id = ? AND discord_id = ? AND status = 'pending' AND deleted_at IS NULL LIMIT 1"
  ).bind(guildId, u.discord_id).first();
  if (open) return c.json({ error: "\u0423 \u0442\u0435\u0431\u044F \u0443\u0436\u0435 \u0435\u0441\u0442\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u0430\u044F \u0437\u0430\u044F\u0432\u043A\u0430" }, 409);
  const externalId = crypto.randomUUID();
  const res = await c.env.DB.prepare(
    "INSERT INTO applications (external_id, guild_id, discord_id, status, answers, target_channel_id) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(externalId, guildId, u.discord_id, "pending", JSON.stringify(answers), targetChannelId).run();
  const row = await c.env.DB.prepare("SELECT * FROM applications WHERE id = ?").bind(res.meta.last_row_id).first();
  return c.json(await withPeople(c.env, row));
});
apps.post("/:guildId/applications/:id/claim", async (c) => {
  const guildId = c.req.param("guildId");
  const id = c.req.param("id");
  const u = await me(c, c.env);
  const role = roleOf(u);
  if (!u || !u.discord_id || RANK[role] < RANK.recruiter) return c.json({ error: "Forbidden" }, 403);
  if (role !== "owner" && u.guild_id !== guildId) return c.json({ error: "Forbidden" }, 403);
  const row = await c.env.DB.prepare(
    "SELECT * FROM applications WHERE id = ? AND guild_id = ? AND deleted_at IS NULL"
  ).bind(id, guildId).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  if (row.status !== "pending") return c.json({ error: "\u0417\u0430\u044F\u0432\u043A\u0430 \u0443\u0436\u0435 \u0437\u0430\u043A\u0440\u044B\u0442\u0430" }, 409);
  if (row.claimed_by && row.claimed_by !== u.discord_id && role !== "owner") {
    return c.json({ error: "\u042D\u0442\u0443 \u0437\u0430\u044F\u0432\u043A\u0443 \u0443\u0436\u0435 \u0432\u0437\u044F\u043B \u0434\u0440\u0443\u0433\u043E\u0439 \u0447\u0435\u043B\u043E\u0432\u0435\u043A. \u041F\u0435\u0440\u0435\u0445\u0432\u0430\u0442 \u2014 \u0442\u043E\u043B\u044C\u043A\u043E \u0443 \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430" }, 409);
  }
  await c.env.DB.prepare(
    "UPDATE applications SET claimed_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).bind(u.discord_id, id).run();
  const updated = await c.env.DB.prepare("SELECT * FROM applications WHERE id = ?").bind(id).first();
  return c.json(await withPeople(c.env, updated));
});
apps.post("/:guildId/applications/:id/decide", async (c) => {
  const guildId = c.req.param("guildId");
  const id = c.req.param("id");
  const u = await me(c, c.env);
  const role = roleOf(u);
  if (!u || RANK[role] < RANK.admin) return c.json({ error: "Forbidden" }, 403);
  if (role !== "owner" && u.guild_id !== guildId) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json();
  const row = await c.env.DB.prepare(
    "SELECT * FROM applications WHERE id = ? AND guild_id = ? AND deleted_at IS NULL"
  ).bind(id, guildId).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  if (row.status !== "pending") return c.json({ error: "\u0417\u0430\u044F\u0432\u043A\u0430 \u0443\u0436\u0435 \u0437\u0430\u043A\u0440\u044B\u0442\u0430" }, 409);
  if (!row.claimed_by) {
    return c.json({ error: "\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u043E\u0437\u044C\u043C\u0438 \u0437\u0430\u044F\u0432\u043A\u0443" }, 409);
  }
  if (row.claimed_by !== u.discord_id && role !== "owner") {
    return c.json({ error: "\u042D\u0442\u0443 \u0437\u0430\u044F\u0432\u043A\u0443 \u043C\u043E\u0436\u0435\u0442 \u0440\u0435\u0448\u0438\u0442\u044C \u0442\u043E\u043B\u044C\u043A\u043E \u0442\u043E\u0442, \u043A\u0442\u043E \u0435\u0451 \u0432\u0437\u044F\u043B (\u0438\u043B\u0438 \u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446)" }, 403);
  }
  await c.env.DB.prepare(
    "UPDATE applications SET status = ?, decided_by = ?, admin_notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).bind(body.accepted ? "approved" : "rejected", u.discord_id || u.email, body.reason || null, id).run();
  await writeActionLog(c.env, guildId, {
    action: body.accepted ? "application_approved" : "application_rejected",
    entity_type: "application",
    entity_id: row.external_id || id,
    actor_discord_id: u.discord_id || null,
    actor_username: u.email || null,
    reason: body.reason || null,
    details: { source: "site", applicant: row.discord_id }
  });
  const updated = await c.env.DB.prepare("SELECT * FROM applications WHERE id = ?").bind(id).first();
  return c.json(await withPeople(c.env, updated));
});
apps.post("/:guildId/applications/:id/delete", async (c) => {
  const guildId = c.req.param("guildId");
  const id = c.req.param("id");
  const u = await me(c, c.env);
  const role = roleOf(u);
  if (!u || RANK[role] < RANK.admin) return c.json({ error: "Forbidden" }, 403);
  if (role !== "owner" && u.guild_id !== guildId) return c.json({ error: "Forbidden" }, 403);
  const row = await c.env.DB.prepare(
    "SELECT * FROM applications WHERE id = ? AND guild_id = ? AND deleted_at IS NULL"
  ).bind(id, guildId).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  const body = await c.req.json().catch(() => ({}));
  const reason = (body.reason || "").trim().slice(0, 500) || "\u0423\u0434\u0430\u043B\u0435\u043D\u043E \u0434\u043B\u044F \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E\u0439 \u043F\u043E\u0434\u0430\u0447\u0438";
  await c.env.DB.prepare(
    "UPDATE applications SET deleted_at = CURRENT_TIMESTAMP, delete_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).bind(reason, id).run();
  await writeActionLog(c.env, guildId, {
    action: "application_delete",
    entity_type: "application",
    entity_id: row.external_id || id,
    actor_discord_id: u.discord_id || null,
    actor_username: u.email || null,
    reason,
    details: { applicant: row.discord_id, status: row.status, source: "site" }
  });
  return c.json({ ok: true, id });
});
apps.get("/:guildId/applications/:id/messages", async (c) => {
  const guildId = c.req.param("guildId");
  const id = c.req.param("id");
  const u = await me(c, c.env);
  if (!u) return c.json({ error: "Forbidden" }, 403);
  const row = await c.env.DB.prepare(
    "SELECT * FROM applications WHERE id = ? AND guild_id = ? AND deleted_at IS NULL"
  ).bind(id, guildId).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  const role = roleOf(u);
  const isStaff4 = RANK[role] >= RANK.recruiter && (role === "owner" || u.guild_id === guildId);
  if (!isStaff4 && u.discord_id !== row.discord_id) return c.json({ error: "Forbidden" }, 403);
  const msgs = await c.env.DB.prepare(
    "SELECT * FROM application_messages WHERE application_id = ? ORDER BY created_at ASC LIMIT 500"
  ).bind(id).all();
  return c.json({ messages: msgs.results });
});
apps.post("/:guildId/applications/:id/messages", async (c) => {
  const guildId = c.req.param("guildId");
  const id = c.req.param("id");
  const u = await me(c, c.env);
  if (!u || !u.discord_id) return c.json({ error: "Forbidden" }, 403);
  const row = await c.env.DB.prepare(
    "SELECT * FROM applications WHERE id = ? AND guild_id = ? AND deleted_at IS NULL"
  ).bind(id, guildId).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  if (row.status !== "pending") {
    return c.json({ error: "\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0437\u0430\u043A\u0440\u044B\u0442\u0430: \u0437\u0430\u044F\u0432\u043A\u0430 \u0443\u0436\u0435 \u043F\u0440\u0438\u043D\u044F\u0442\u0430 \u0438\u043B\u0438 \u043E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u0430" }, 409);
  }
  const role = roleOf(u);
  const isTaker = row.claimed_by === u.discord_id;
  const isPrivileged = role === "owner";
  if (!isTaker && !isPrivileged) {
    return c.json({ error: "\u041F\u0438\u0441\u0430\u0442\u044C \u043C\u043E\u0436\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0432\u0437\u044F\u0432\u0448\u0438\u0439 \u0437\u0430\u044F\u0432\u043A\u0443" }, 403);
  }
  const body = await c.req.json();
  const content = (body.content || "").trim().slice(0, 2e3);
  if (!content) return c.json({ error: "\u041F\u0443\u0441\u0442\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435" }, 400);
  const res = await c.env.DB.prepare(
    "INSERT INTO application_messages (application_id, author_discord_id, content, from_site, delivered_to_discord) VALUES (?, ?, ?, 1, 0)"
  ).bind(id, u.discord_id, content).run();
  return c.json({ id: res.meta.last_row_id });
});
apps.get("/:guildId/applications-updates", async (c) => {
  if (!isBot(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const guildId = c.req.param("guildId");
  const since = c.req.query("since") || "1970-01-01 00:00:00";
  const changed = await c.env.DB.prepare(
    "SELECT * FROM applications WHERE guild_id = ? AND updated_at >= ? ORDER BY updated_at ASC LIMIT 100"
  ).bind(guildId, since).all();
  const outbox = await c.env.DB.prepare(
    `SELECT m.* FROM application_messages m
     JOIN applications a ON a.id = m.application_id
     WHERE a.guild_id = ? AND m.delivered_to_discord = 0 AND m.from_site = 1
     ORDER BY m.created_at ASC LIMIT 100`
  ).bind(guildId).all();
  return c.json({ applications: changed.results, outbox: outbox.results });
});
apps.post("/:guildId/applications/:id/delivered", async (c) => {
  if (!isBot(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const id = c.req.param("id");
  const body = await c.req.json();
  if (body.message_ids?.length) {
    const placeholders = body.message_ids.map(() => "?").join(",");
    await c.env.DB.prepare(
      `UPDATE application_messages SET delivered_to_discord = 1 WHERE id IN (${placeholders})`
    ).bind(...body.message_ids).run();
  }
  if (body.thread_id || body.log_message_id) {
    await c.env.DB.prepare(
      "UPDATE applications SET thread_id = COALESCE(?, thread_id), log_message_id = COALESCE(?, log_message_id) WHERE id = ?"
    ).bind(body.thread_id || null, body.log_message_id || null, id).run();
  }
  return c.json({ ok: true });
});
var applicationsRoutes = apps;

// workers/api/src/routes/showcase.ts
var showcase = new Hono2();
async function isOwner(c, env) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return false;
  const payload = await verifyToken(header.substring(7), env.SECRET_KEY);
  return payload?.role === "owner";
}
showcase.get("/", async (c) => {
  let mine = null;
  const header = c.req.header("Authorization");
  if (header?.startsWith("Bearer ")) {
    mine = await verifyToken(header.substring(7), c.env.SECRET_KEY);
  }
  const showAll = c.req.query("all") === "1" && mine?.role === "owner";
  const result = showAll ? await c.env.DB.prepare(
    "SELECT * FROM showcase_servers ORDER BY sort_order ASC, id ASC"
  ).all() : await c.env.DB.prepare(
    "SELECT * FROM showcase_servers WHERE is_active = 1 ORDER BY sort_order ASC, id ASC"
  ).all();
  const items = await Promise.all(
    result.results.map(async (s) => {
      let memberCount = null;
      let guildName = null;
      if (s.guild_id && c.env.DISCORD_BOT_TOKEN) {
        try {
          const resp = await fetch(
            `${c.env.DISCORD_API_ENDPOINT}/guilds/${s.guild_id}?with_counts=true`,
            { headers: { Authorization: `Bot ${c.env.DISCORD_BOT_TOKEN}` } }
          );
          if (resp.ok) {
            const g = await resp.json();
            memberCount = g.approximate_member_count ?? null;
            guildName = g.name ?? null;
          }
        } catch {
        }
      }
      return { ...s, member_count: memberCount, guild_name: guildName };
    })
  );
  return c.json({ servers: items });
});
showcase.post("/", async (c) => {
  if (!await isOwner(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json();
  if (!body.title || !body.invite_url) {
    return c.json({ error: "\u041D\u0443\u0436\u043D\u043E \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0438 \u0441\u0441\u044B\u043B\u043A\u0430-\u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435" }, 400);
  }
  const res = await c.env.DB.prepare(
    `INSERT INTO showcase_servers (guild_id, title, description, majestic_server, invite_url, sort_order)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).bind(
    body.guild_id || null,
    body.title,
    body.description || null,
    body.majestic_server || null,
    body.invite_url,
    body.sort_order ?? 0
  ).run();
  return c.json({ id: res.meta.last_row_id });
});
showcase.put("/:id", async (c) => {
  if (!await isOwner(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const id = c.req.param("id");
  const body = await c.req.json();
  await c.env.DB.prepare(
    `UPDATE showcase_servers SET
       guild_id = COALESCE(?, guild_id), title = COALESCE(?, title),
       description = COALESCE(?, description), majestic_server = COALESCE(?, majestic_server),
       invite_url = COALESCE(?, invite_url), sort_order = COALESCE(?, sort_order),
       is_active = COALESCE(?, is_active), updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  ).bind(
    body.guild_id ?? null,
    body.title ?? null,
    body.description ?? null,
    body.majestic_server ?? null,
    body.invite_url ?? null,
    body.sort_order ?? null,
    body.is_active ?? null,
    id
  ).run();
  return c.json({ ok: true });
});
showcase.delete("/:id", async (c) => {
  if (!await isOwner(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  await c.env.DB.prepare("DELETE FROM showcase_servers WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});
var showcaseRoutes = showcase;

// workers/api/src/routes/prices.ts
var prices = new Hono2();
async function isAdmin(c, env) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return false;
  const token = header.substring(7);
  if (env.SYNC_SECRET && token === env.SYNC_SECRET) return true;
  const payload = await verifyToken(token, env.SECRET_KEY);
  return payload?.role === "owner" || payload?.role === "admin";
}
prices.get("/", async (c) => {
  const result = await c.env.DB.prepare(
    "SELECT item_key, price, updated_at FROM prices ORDER BY item_key ASC"
  ).all();
  return c.json({ prices: result.results });
});
prices.put("/", async (c) => {
  if (!await isAdmin(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json();
  const items = body.items || {};
  const keys = Object.keys(items).filter((k) => k.trim());
  if (keys.length === 0) return c.json({ error: "Empty items" }, 400);
  if (keys.length > 200) return c.json({ error: "Too many items" }, 400);
  const batch = keys.map((k) => {
    const price = Number(items[k]);
    if (!isFinite(price) || price < 0) throw new Error(`Bad price for ${k}`);
    return c.env.DB.prepare(
      `INSERT INTO prices (item_key, price, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(item_key) DO UPDATE SET price = ?, updated_at = CURRENT_TIMESTAMP`
    ).bind(k.trim(), price, price);
  });
  await c.env.DB.batch(batch);
  const result = await c.env.DB.prepare(
    "SELECT item_key, price, updated_at FROM prices ORDER BY item_key ASC"
  ).all();
  return c.json({ prices: result.results });
});
var pricesRoutes = prices;

// workers/api/src/routes/_discord.ts
async function enrichPerson(env, discordId) {
  if (!discordId) return { id: null, username: null, avatar: null };
  try {
    const resp = await fetch(`${env.DISCORD_API_ENDPOINT}/users/${discordId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }
    });
    if (!resp.ok) throw new Error("discord api");
    const u = await resp.json();
    const avatar = u.avatar ? `https://cdn.discordapp.com/avatars/${discordId}/${u.avatar}.png?size=128` : null;
    const username = u.discriminator && u.discriminator !== "0" ? `${u.username}#${u.discriminator}` : u.username;
    return { id: discordId, username, avatar };
  } catch {
    return { id: discordId, username: null, avatar: null };
  }
}
async function enrichMany(env, rows, idField) {
  return Promise.all(
    rows.map(async (r) => ({ ...r, person: await enrichPerson(env, r[idField]) }))
  );
}

// workers/api/src/routes/bonus.ts
var bonus = new Hono2();
async function caller2(c, env) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.substring(7);
  if (env.SYNC_SECRET && token === env.SYNC_SECRET) {
    return { role: "bot", guild_id: void 0, discord_id: void 0 };
  }
  const payload = await verifyToken(token, env.SECRET_KEY);
  if (!payload) return null;
  if (payload.user_type === "owner") return { role: "owner", guild_id: void 0, discord_id: void 0 };
  return {
    role: payload.role || "user",
    guild_id: payload.guild_id,
    discord_id: payload.discord_id
  };
}
function sameGuild(who, guildId) {
  return who.role === "owner" || who.role === "bot" || who.guild_id === guildId;
}
function isStaff(role) {
  return role === "owner" || role === "bot" || role === "admin" || role === "recruiter";
}
function isAdmin2(role) {
  return role === "owner" || role === "bot" || role === "admin";
}
function ruDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso || "";
}
function reportWeek(r) {
  let start = String(r?.week_start || "");
  let end = String(r?.week_end || "");
  if (!start || !end) {
    const m = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})/.exec(String(r?.reason || ""));
    if (m) {
      start = start || m[1];
      end = end || m[2];
    }
  }
  return { week_start: start, week_end: end };
}
function currentWeek() {
  const shifted = new Date(Date.now() + 3 * 36e5);
  let day2 = (shifted.getUTCDay() + 6) % 7;
  if (day2 === 0 && shifted.getUTCHours() < 7) day2 = 7;
  const mon = new Date(Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate() - day2
  ));
  const sun = new Date(mon.getTime() + 6 * 864e5);
  return { week_start: mon.toISOString().slice(0, 10), week_end: sun.toISOString().slice(0, 10) };
}
function contractDay(createdAt) {
  const s = (createdAt || "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return "";
}
async function calcBonus(env, guildId, discordId, weekStart, weekEnd) {
  const prices2 = await env.DB.prepare("SELECT item_key, price FROM prices").all();
  const pmap = {};
  for (const p of prices2.results) {
    pmap[p.item_key] = Number(p.price || 0);
  }
  let rankSort = 0;
  try {
    if (env.DISCORD_BOT_TOKEN) {
      const mresp = await fetch(
        `${env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${discordId}`,
        { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } }
      );
      if (mresp.ok) {
        const member = await mresp.json();
        const ranks2 = await env.DB.prepare(
          "SELECT role_id, sort_order FROM ranks WHERE guild_id = ?"
        ).bind(guildId).all();
        for (const r of ranks2.results) {
          if (r.role_id && (member.roles || []).includes(r.role_id)) {
            rankSort = Math.max(rankSort, r.sort_order || 0);
          }
        }
      }
    }
  } catch {
  }
  const rows = await env.DB.prepare(
    `SELECT contract_type, price, details, created_at FROM contracts
     WHERE guild_id = ? AND discord_id = ? AND status = 'approved' AND deleted_at IS NULL`
  ).bind(guildId, discordId).all();
  let contracts2 = 0;
  let rank = 0;
  let tuning = 0;
  let count = 0;
  const byType = {};
  for (const c of rows.results) {
    const day2 = contractDay(String(c.created_at || ""));
    if (!day2 || day2 < weekStart || day2 > weekEnd) continue;
    count++;
    const ct = c.contract_type;
    let det = {};
    try {
      det = JSON.parse(c.details || "{}");
    } catch {
    }
    const base = contractBasePrice(ct, c.price, det, pmap);
    contracts2 += base;
    byType[ct] = (byType[ct] || 0) + 1;
    if (ct === "\u0442\u043E\u0432\u0430\u0440\u044B" || ct === "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0441\u0434\u0430\u0447\u0430") rank += rankSort * 1e3;
    if (ct === "\u0442\u044E\u043D\u0438\u043D\u0433" || ct === "\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B") tuning += rankSort * 100;
  }
  return { contracts: contracts2, rank, tuning, total: contracts2 + rank + tuning, count, byType };
}
bonus.get("/:guildId/bonus", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await caller2(c, c.env);
  if (!who || !sameGuild(who, guildId)) return c.json({ error: "Forbidden" }, 403);
  const status = c.req.query("status");
  const since = c.req.query("since");
  const filterDid = c.req.query("discord_id");
  let query = "SELECT * FROM bonus_reports WHERE guild_id = ?";
  const params = [guildId];
  const mayManage = await canManageBonuses(c.env, who, guildId);
  if (!isStaff(who.role) && !mayManage) {
    if (!who.discord_id) return c.json({ error: "Forbidden" }, 403);
    query += " AND recipient_discord_id = ?";
    params.push(who.discord_id);
  } else if (filterDid) {
    query += " AND recipient_discord_id = ?";
    params.push(filterDid);
  }
  if (status) {
    query += " AND status = ?";
    params.push(status);
  }
  if (since) {
    query += " AND (created_at >= ? OR updated_at >= ?)";
    params.push(since, since);
  }
  query += " ORDER BY created_at DESC LIMIT 200";
  const result = await c.env.DB.prepare(query).bind(...params).all();
  const items = await enrichMany(c.env, result.results, "recipient_discord_id");
  return c.json(items);
});
bonus.post("/:guildId/bonus", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await caller2(c, c.env);
  if (!who) return c.json({ error: "\u0421\u0435\u0441\u0441\u0438\u044F \u0438\u0441\u0442\u0435\u043A\u043B\u0430, \u0432\u043E\u0439\u0434\u0438 \u0437\u0430\u043D\u043E\u0432\u043E" }, 401);
  if (!sameGuild(who, guildId)) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json();
  const requestedRecipient = body.recipient_discord_id ? String(body.recipient_discord_id).trim() : "";
  if (requestedRecipient && requestedRecipient !== who.discord_id && !isAdmin2(who.role)) {
    return c.json({ error: "\u041F\u043E\u0434\u0430\u0442\u044C \u0437\u0430 \u0434\u0440\u0443\u0433\u043E\u0433\u043E \u043C\u043E\u0436\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0430\u0434\u043C\u0438\u043D" }, 403);
  }
  const recipient = requestedRecipient || who.discord_id;
  if (!recipient) return c.json({ error: "\u041D\u0443\u0436\u0435\u043D Discord ID \u043F\u043E\u043B\u0443\u0447\u0430\u0442\u0435\u043B\u044F" }, 403);
  let { week_start, week_end } = body;
  const cur = currentWeek();
  if (!week_start || !week_end) {
    week_start = cur.week_start;
    week_end = cur.week_end;
  }
  if (week_start !== cur.week_start || week_end !== cur.week_end) {
    return c.json({ error: "\u041F\u0440\u0435\u043C\u0438\u044F \u043F\u043E\u0434\u0430\u0435\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E \u0437\u0430 \u0442\u0435\u043A\u0443\u0449\u0443\u044E \u043D\u0435\u0434\u0435\u043B\u044E" }, 400);
  }
  const dup = await c.env.DB.prepare(
    `SELECT id FROM bonus_reports WHERE guild_id = ? AND recipient_discord_id = ?
     AND week_start = ? AND week_end = ? AND status IN ('pending','approved') LIMIT 1`
  ).bind(guildId, recipient, week_start, week_end).first();
  if (dup) return c.json({ error: "\u041F\u0440\u0435\u043C\u0438\u044F \u0437\u0430 \u044D\u0442\u0443 \u043D\u0435\u0434\u0435\u043B\u044E \u0443\u0436\u0435 \u043F\u043E\u0434\u0430\u043D\u0430" }, 409);
  const allApproved = await c.env.DB.prepare(
    `SELECT id, contract_type, price, created_at FROM contracts
     WHERE guild_id = ? AND discord_id = ? AND status = 'approved' AND deleted_at IS NULL`
  ).bind(guildId, recipient).all();
  const inWeek = allApproved.results.filter((r) => {
    const day2 = contractDay(String(r.created_at || ""));
    return day2 && day2 >= week_start && day2 <= week_end;
  });
  if (inWeek.length === 0) {
    return c.json({ error: "\u041D\u0435\u0442 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u043D\u044B\u0445 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u043E\u0432 \u0437\u0430 \u0442\u0435\u043A\u0443\u0449\u0443\u044E \u043D\u0435\u0434\u0435\u043B\u044E \u2014 \u043F\u0440\u0435\u043C\u0438\u044E \u043F\u043E\u0434\u0430\u0432\u0430\u0442\u044C \u043D\u0435\u0447\u0435\u0433\u043E" }, 400);
  }
  const res = await c.env.DB.prepare(
    `INSERT INTO bonus_reports (guild_id, reporter_discord_id, recipient_discord_id,
      recipient_nickname, bonus_type, amount, reason, status, contracts_json, week_start, week_end)
     VALUES (?, ?, ?, ?, 'weekly', 0, ?, 'pending', ?, ?, ?)`
  ).bind(
    guildId,
    who.discord_id || recipient,
    recipient,
    recipient,
    `${week_start}..${week_end}`,
    JSON.stringify(inWeek),
    week_start,
    week_end
  ).run();
  const row = await c.env.DB.prepare("SELECT * FROM bonus_reports WHERE id = ?").bind(res.meta.last_row_id).first();
  const preview = await calcBonus(c.env, guildId, recipient, week_start, week_end);
  return c.json({ ...row, calc: preview });
});
bonus.get("/:guildId/bonus/preview", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await caller2(c, c.env);
  if (!who) return c.json({ error: "\u0421\u0435\u0441\u0441\u0438\u044F \u0438\u0441\u0442\u0435\u043A\u043B\u0430, \u0432\u043E\u0439\u0434\u0438 \u0437\u0430\u043D\u043E\u0432\u043E" }, 401);
  if (!who.discord_id) return c.json({ error: "Forbidden" }, 403);
  if (!sameGuild(who, guildId)) return c.json({ error: "Forbidden" }, 403);
  const cur = currentWeek();
  const calc = await calcBonus(c.env, guildId, who.discord_id, cur.week_start, cur.week_end);
  return c.json({ ...cur, ...calc });
});
bonus.get("/:guildId/bonus/overview", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await caller2(c, c.env);
  if (!who || !sameGuild(who, guildId)) return c.json({ error: "Forbidden" }, 403);
  if (!await canManageBonuses(c.env, who, guildId)) return c.json({ error: "Forbidden" }, 403);
  const cur = currentWeek();
  const weekStart = c.req.query("week_start") || cur.week_start;
  const weekEnd = c.req.query("week_end") || cur.week_end;
  const all = c.req.query("all") === "1" || c.req.query("all") === "true";
  const approved = await c.env.DB.prepare(
    `SELECT id, discord_id, contract_type, price, created_at, status FROM contracts
     WHERE guild_id = ? AND status = 'approved' AND deleted_at IS NULL`
  ).bind(guildId).all();
  const byUser = /* @__PURE__ */ new Map();
  const contractsByUser = /* @__PURE__ */ new Map();
  const currentWeekContracts = /* @__PURE__ */ new Set();
  for (const r of approved.results) {
    const day2 = contractDay(String(r.created_at || ""));
    if (!day2) continue;
    const id = String(r.discord_id || "");
    if (!id) continue;
    if (day2 >= cur.week_start && day2 <= cur.week_end) currentWeekContracts.add(id);
    if (!all && (day2 < weekStart || day2 > weekEnd)) continue;
    const curUser = byUser.get(id) || { discord_id: id, contracts_count: 0, contracts_sum: 0 };
    curUser.contracts_count++;
    curUser.contracts_sum += Number(r.price || 0);
    byUser.set(id, curUser);
    const list = contractsByUser.get(id) || [];
    list.push({
      id: r.id,
      contract_type: r.contract_type,
      price: Number(r.price || 0),
      created_at: r.created_at,
      day: day2,
      status: r.status
    });
    contractsByUser.set(id, list);
  }
  const reports = await c.env.DB.prepare(
    `SELECT b.*, u.static as user_static FROM bonus_reports b
     LEFT JOIN users u ON u.discord_id = b.recipient_discord_id AND u.guild_id = b.guild_id
     WHERE b.guild_id = ? ORDER BY b.id DESC`
  ).bind(guildId).all();
  const reportByUser = /* @__PURE__ */ new Map();
  const reportsByUser = /* @__PURE__ */ new Map();
  const currentWeekReportStatuses = /* @__PURE__ */ new Map();
  for (const raw2 of reports.results) {
    const id = String(raw2.recipient_discord_id || "");
    if (!id) continue;
    const w = reportWeek(raw2);
    const r = { ...raw2, week_start: w.week_start, week_end: w.week_end };
    if (w.week_start === cur.week_start && w.week_end === cur.week_end) {
      const st = currentWeekReportStatuses.get(id) || /* @__PURE__ */ new Set();
      st.add(String(raw2.status || ""));
      currentWeekReportStatuses.set(id, st);
    }
    if (!all && (w.week_start !== weekStart || w.week_end !== weekEnd)) continue;
    const list = reportsByUser.get(id) || [];
    list.push(r);
    reportsByUser.set(id, list);
    if (!reportByUser.has(id)) reportByUser.set(id, r);
  }
  for (const id of reportsByUser.keys()) {
    if (!byUser.has(id)) byUser.set(id, { discord_id: id, contracts_count: 0, contracts_sum: 0 });
  }
  const statics = await c.env.DB.prepare(
    "SELECT discord_id, static FROM users WHERE guild_id = ?"
  ).bind(guildId).all();
  const staticByUser = /* @__PURE__ */ new Map();
  for (const r of statics.results) {
    staticByUser.set(String(r.discord_id), String(r.static || ""));
  }
  const rows = [...byUser.values()].map((row) => {
    const id = row.discord_id;
    const list = reportsByUser.get(id) || [];
    const latest = reportByUser.get(id) || null;
    const activeThisWeek = currentWeekReportStatuses.get(id);
    return {
      ...row,
      static: latest?.user_static || staticByUser.get(id) || null,
      contracts: contractsByUser.get(id) || [],
      report: latest,
      reports: list,
      reports_count: list.length,
      approved_count: list.filter((r) => r.status === "approved").length,
      rejected_count: list.filter((r) => r.status === "rejected").length,
      can_submit: currentWeekContracts.has(id) && !(activeThisWeek?.has("pending") || activeThisWeek?.has("approved"))
    };
  });
  const people = await enrichMany(c.env, rows, "discord_id");
  const includedReports = [...reportsByUser.values()].flat();
  const approvedReports = includedReports.filter((r) => r.status === "approved");
  return c.json({
    week_start: weekStart,
    week_end: weekEnd,
    scope: all ? "all" : "week",
    users: people,
    total_contracts: people.reduce((s, p) => s + (p.contracts_count || 0), 0),
    total_contracts_sum: people.reduce((s, p) => s + (p.contracts_sum || 0), 0),
    total_bonus: approvedReports.reduce((s, r) => s + Number(r.amount || 0), 0),
    approved_count: approvedReports.length,
    rejected_count: includedReports.filter((r) => r.status === "rejected").length,
    pending_count: includedReports.filter((r) => r.status === "pending").length
  });
});
bonus.get("/:guildId/bonus/access", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await caller2(c, c.env);
  return c.json({ allowed: !!who && await canManageBonuses(c.env, who, guildId) });
});
bonus.put("/:guildId/bonus/:id/approve", async (c) => {
  const guildId = c.req.param("guildId");
  const id = c.req.param("id");
  const who = await caller2(c, c.env);
  if (!who || !sameGuild(who, guildId)) return c.json({ error: "Forbidden" }, 403);
  if (!await canManageBonuses(c.env, who, guildId)) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const row = await c.env.DB.prepare(
    "SELECT * FROM bonus_reports WHERE id = ? AND guild_id = ?"
  ).bind(id, guildId).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  if (row.status !== "pending") return c.json({ error: "\u0423\u0436\u0435 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u043D\u0430" }, 409);
  const calc = await calcBonus(c.env, guildId, row.recipient_discord_id, row.week_start, row.week_end);
  const amount = calc.total;
  await c.env.DB.prepare(
    "UPDATE bonus_reports SET status = ?, amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).bind("approved", amount, id).run();
  const updated = await c.env.DB.prepare("SELECT * FROM bonus_reports WHERE id = ?").bind(id).first();
  const actor = actorLabel(who);
  await writeActionLog(c.env, guildId, {
    action: "bonus_approve",
    entity_type: "bonus_report",
    entity_id: id,
    actor_discord_id: who?.discord_id,
    reason: null,
    details: {
      recipient: row.recipient_discord_id,
      week_start: row.week_start,
      week_end: row.week_end,
      amount,
      contracts: calc.contracts,
      rank: calc.rank,
      tuning: calc.tuning
    }
  });
  await postLogEmbed(c.env, guildId, {
    title: "\u2705 \u041F\u0440\u0435\u043C\u0438\u044F \u043F\u0440\u0438\u043D\u044F\u0442\u0430 (\u0441\u0430\u0439\u0442)",
    color: 3066993,
    fields: [
      { name: "\u041F\u0440\u0435\u043C\u0438\u044F", value: `#${id}`, inline: true },
      { name: "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C", value: `<@${row.recipient_discord_id}>`, inline: true },
      { name: "\u041D\u0435\u0434\u0435\u043B\u044F", value: `${ruDate(row.week_start)} \u2014 ${ruDate(row.week_end)}`, inline: true },
      { name: "\u0421\u0443\u043C\u043C\u0430", value: String(amount), inline: true },
      { name: "\u0420\u0430\u0441\u0447\u0451\u0442", value: `\u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u044B ${calc.contracts} \u2022 \u0440\u0430\u043D\u0433 +${calc.rank} \u2022 \u0442\u044E\u043D\u0438\u043D\u0433 +${calc.tuning}`, inline: false },
      { name: "\u041A\u0442\u043E \u043F\u0440\u0438\u043D\u044F\u043B", value: actor, inline: false }
    ]
  }, "bonus");
  return c.json({ ...updated, calc });
});
bonus.put("/:guildId/bonus/:id/reject", async (c) => {
  const guildId = c.req.param("guildId");
  const id = c.req.param("id");
  const who = await caller2(c, c.env);
  if (!who || !sameGuild(who, guildId)) return c.json({ error: "Forbidden" }, 403);
  if (!await canManageBonuses(c.env, who, guildId)) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const row = await c.env.DB.prepare(
    "SELECT * FROM bonus_reports WHERE id = ? AND guild_id = ?"
  ).bind(id, guildId).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  if (row.status !== "pending") return c.json({ error: "\u0423\u0436\u0435 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u043D\u0430" }, 409);
  const reason = String(body.reason || "").trim() || String(row.reason || "");
  await c.env.DB.prepare(
    "UPDATE bonus_reports SET status = ?, reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).bind("rejected", reason, id).run();
  const updated = await c.env.DB.prepare("SELECT * FROM bonus_reports WHERE id = ?").bind(id).first();
  const actor = actorLabel(who);
  await writeActionLog(c.env, guildId, {
    action: "bonus_reject",
    entity_type: "bonus_report",
    entity_id: id,
    actor_discord_id: who?.discord_id,
    reason,
    details: { recipient: row.recipient_discord_id, week_start: row.week_start, week_end: row.week_end }
  });
  await postLogEmbed(c.env, guildId, {
    title: "\u274C \u041F\u0440\u0435\u043C\u0438\u044F \u043E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u0430 (\u0441\u0430\u0439\u0442)",
    color: 15158332,
    fields: [
      { name: "\u041F\u0440\u0435\u043C\u0438\u044F", value: `#${id}`, inline: true },
      { name: "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C", value: `<@${row.recipient_discord_id}>`, inline: true },
      { name: "\u041D\u0435\u0434\u0435\u043B\u044F", value: `${ruDate(row.week_start)} \u2014 ${ruDate(row.week_end)}`, inline: true },
      { name: "\u041A\u0442\u043E \u043E\u0442\u043A\u043B\u043E\u043D\u0438\u043B", value: actor, inline: false },
      { name: "\u041F\u0440\u0438\u0447\u0438\u043D\u0430", value: clip(reason || "\u2014"), inline: false }
    ]
  }, "bonus");
  return c.json(updated);
});
bonus.get("/:guildId/bonus/export", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await caller2(c, c.env);
  if (!who || !sameGuild(who, guildId)) return c.json({ error: "Forbidden" }, 403);
  if (!await canManageBonuses(c.env, who, guildId)) {
    return c.json({ error: "Forbidden" }, 403);
  }
  let weekStart = c.req.query("week_start") || "";
  let weekEnd = c.req.query("week_end") || "";
  if (!weekStart || !weekEnd) {
    const now = /* @__PURE__ */ new Date();
    const day2 = (now.getUTCDay() + 6) % 7;
    const mon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day2));
    const prevSun = new Date(mon.getTime() - 864e5);
    const prevMon = new Date(prevSun.getTime() - 6 * 864e5);
    weekStart = prevMon.toISOString().slice(0, 10);
    weekEnd = prevSun.toISOString().slice(0, 10);
  }
  const rows = await c.env.DB.prepare(
    `SELECT b.*, u.static as user_static FROM bonus_reports b
     LEFT JOIN users u ON u.discord_id = b.recipient_discord_id AND u.guild_id = b.guild_id
     WHERE b.guild_id = ? AND b.status = 'approved'
     AND b.week_start = ? AND b.week_end = ?
     ORDER BY u.static ASC`
  ).bind(guildId, weekStart, weekEnd).all();
  const commentParam = c.req.query("comment") || "";
  const lines = [];
  for (const r of rows.results) {
    const comment = (commentParam || `\u043F\u0440\u0435\u043C\u0438\u044F \u0437\u0430 \u043D\u0435\u0434\u0435\u043B\u044E \u0441 ${ruDate(weekStart)} \u043F\u043E ${ruDate(weekEnd)}`).replace(/\s*\r?\n\s*/g, " ").trim();
    const clean = (value) => value.replace(/;/g, ",");
    lines.push([clean(String(r.user_static || r.recipient_discord_id)), clean(String(r.amount ?? 0)), clean(comment)].join(";"));
  }
  return new Response("\uFEFF" + lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="bonus_${weekStart}_${weekEnd}.txt"`
    }
  });
});
var bonusRoutes = bonus;

// workers/api/src/routes/panels.ts
var panels = new Hono2();
async function isAdmin3(c, env) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return false;
  const payload = await verifyToken(header.substring(7), env.SECRET_KEY);
  return payload?.role === "owner" || payload?.role === "admin";
}
function isBot2(c, env) {
  const token = (c.req.header("Authorization") || "").substring(7);
  return !!env.SYNC_SECRET && token === env.SYNC_SECRET;
}
panels.post("/tasks", async (c) => {
  if (!await isAdmin3(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json();
  if (!body.guild_id || !["admin_hub", "profile", "family"].includes(body.panel_type || "") || !body.channel_id) {
    return c.json({ error: "\u041D\u0443\u0436\u043D\u043E guild_id, panel_type, channel_id" }, 400);
  }
  const header = c.req.header("Authorization") || "";
  const payload = await verifyToken(header.substring(7), c.env.SECRET_KEY);
  if (payload?.role !== "owner" && payload?.guild_id !== body.guild_id) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const rawImage = (body.image_url || "").trim();
  let imageUrl = null;
  if (rawImage) {
    if (!/^https?:\/\//i.test(rawImage) || rawImage.length > 500) {
      return c.json({ error: "\u041A\u0430\u0440\u0442\u0438\u043D\u043A\u0430: \u043D\u0443\u0436\u043D\u0430 \u0441\u0441\u044B\u043B\u043A\u0430 http(s) \u0434\u043B\u0438\u043D\u043E\u0439 \u0434\u043E 500 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432" }, 400);
    }
    imageUrl = rawImage;
  }
  const res = await c.env.DB.prepare(
    `INSERT INTO panel_tasks
      (guild_id, panel_type, channel_id, title, description, image_url, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    body.guild_id,
    body.panel_type,
    body.channel_id,
    (body.title || "").trim().slice(0, 256) || null,
    (body.description || "").trim().slice(0, 4e3) || null,
    imageUrl,
    payload?.discord_id || payload?.email || null
  ).run();
  return c.json({ id: res.meta.last_row_id });
});
panels.get("/tasks", async (c) => {
  if (!await isAdmin3(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const guildId = c.req.query("guild_id");
  const result = guildId ? await c.env.DB.prepare("SELECT * FROM panel_tasks WHERE guild_id = ? ORDER BY id DESC LIMIT 50").bind(guildId).all() : await c.env.DB.prepare("SELECT * FROM panel_tasks ORDER BY id DESC LIMIT 50").all();
  return c.json({ tasks: result.results });
});
panels.get("/tasks/pending", async (c) => {
  if (!isBot2(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const result = await c.env.DB.prepare(
    "SELECT * FROM panel_tasks WHERE status = 'pending' ORDER BY id ASC LIMIT 20"
  ).all();
  return c.json(result.results);
});
panels.put("/tasks/:id", async (c) => {
  if (!isBot2(c, c.env)) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json();
  if (!["done", "error"].includes(body.status || "")) {
    return c.json({ error: "Bad status" }, 400);
  }
  await c.env.DB.prepare(
    "UPDATE panel_tasks SET status = ?, result = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).bind(body.status, body.result || null, c.req.param("id")).run();
  return c.json({ ok: true });
});
var panelsRoutes = panels;

// workers/api/src/routes/ranks.ts
var ranks = new Hono2();
async function isStaff2(c, env, guildId) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return false;
  const token = header.substring(7);
  if (env.SYNC_SECRET && token === env.SYNC_SECRET) return true;
  const payload = await verifyToken(token, env.SECRET_KEY);
  if (!payload) return false;
  if (payload.role === "owner" || payload.role === "admin") {
    return payload.role === "owner" || payload.guild_id === guildId;
  }
  return false;
}
ranks.get("/:guildId/ranks", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await requireAuth(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const rows = await c.env.DB.prepare(
    "SELECT * FROM ranks WHERE guild_id = ? ORDER BY sort_order ASC"
  ).bind(guildId).all();
  return c.json({ ranks: rows.results });
});
ranks.post("/:guildId/ranks", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await isStaff2(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json();
  if (!body.name?.trim()) return c.json({ error: "\u041D\u0443\u0436\u043D\u043E \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435" }, 400);
  const res = await c.env.DB.prepare(
    "INSERT INTO ranks (name, role_id, sort_order, guild_id) VALUES (?, ?, ?, ?)"
  ).bind(body.name.trim(), body.role_id || null, body.sort_order ?? 0, guildId).run();
  return c.json({ id: res.meta.last_row_id });
});
ranks.put("/:guildId/ranks/:id", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await isStaff2(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json();
  await c.env.DB.prepare(
    `UPDATE ranks SET name = COALESCE(?, name), role_id = ?,
       sort_order = COALESCE(?, sort_order) WHERE id = ? AND guild_id = ?`
  ).bind(
    body.name || null,
    body.role_id ?? null,
    body.sort_order ?? null,
    c.req.param("id"),
    guildId
  ).run();
  return c.json({ ok: true });
});
ranks.delete("/:guildId/ranks/:id", async (c) => {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return c.json({ error: "Forbidden" }, 403);
  const payload = await verifyToken(header.substring(7), c.env.SECRET_KEY);
  if (!payload || payload.role !== "owner") return c.json({ error: "Forbidden" }, 403);
  await c.env.DB.prepare("DELETE FROM ranks WHERE id = ? AND guild_id = ?").bind(c.req.param("id"), c.req.param("guildId")).run();
  return c.json({ ok: true });
});
ranks.get("/:guildId/requirements", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await requireAuth(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const main = await c.env.DB.prepare("SELECT * FROM rank_requirements_main").all();
  const alt = await c.env.DB.prepare("SELECT * FROM rank_requirements_alt").all();
  return c.json({ main: main.results, alt: alt.results });
});
ranks.put("/:guildId/requirements", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await isStaff2(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json();
  const batch = [];
  for (const r of body.main || []) {
    batch.push(c.env.DB.prepare(
      `INSERT INTO rank_requirements_main (rank_from, rank_to, family_contracts, admin_only) VALUES (?, ?, ?, ?)
       ON CONFLICT(rank_from, rank_to) DO UPDATE SET family_contracts = ?, admin_only = ?`
    ).bind(
      r.rank_from,
      r.rank_to,
      r.family_contracts,
      Number(r.admin_only || 0),
      r.family_contracts,
      Number(r.admin_only || 0)
    ));
  }
  for (const r of body.alt || []) {
    batch.push(c.env.DB.prepare(
      `INSERT INTO rank_requirements_alt (rank_from, rank_to, family_contracts, tuning_contracts, require_surname_change, admin_only, system_type)
       VALUES (?, ?, ?, ?, 0, ?, 'main')
       ON CONFLICT(rank_from, rank_to) DO UPDATE SET family_contracts = ?, tuning_contracts = ?, require_surname_change = 0, admin_only = ?`
    ).bind(
      r.rank_from,
      r.rank_to,
      r.family_contracts,
      r.tuning_contracts,
      Number(r.admin_only || 0),
      r.family_contracts,
      r.tuning_contracts,
      Number(r.admin_only || 0)
    ));
  }
  for (let i = 0; i < batch.length; i += 50) {
    await c.env.DB.batch(batch.slice(i, i + 50));
  }
  return c.json({ ok: true });
});
var ranksRoutes = ranks;

// workers/api/src/routes/presence.ts
var presence = new Hono2();
var ONLINE_SECONDS = 120;
function seenMs(value) {
  return Date.parse(String(value || "").replace(" ", "T") + "Z") || 0;
}
presence.post("/:guildId/presence/ping", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await requireAuth(c, c.env, guildId);
  if (!who) return c.json({ error: "Forbidden" }, 403);
  const discordId = who.discord_id || (who.role === "owner" ? "owner" : "");
  if (!discordId) return c.json({ error: "Forbidden" }, 403);
  const existing = await c.env.DB.prepare(
    "SELECT last_seen, last_role FROM user_presence WHERE guild_id = ? AND discord_id = ?"
  ).bind(guildId, discordId).first();
  if (existing && existing.last_role === who.role && Date.now() - seenMs(existing.last_seen) < 6e4) {
    return c.json({ ok: true });
  }
  try {
    await c.env.DB.prepare(
      `INSERT INTO user_presence (guild_id, discord_id, last_seen, last_role)
       VALUES (?, ?, CURRENT_TIMESTAMP, ?)
       ON CONFLICT(guild_id, discord_id) DO UPDATE SET
         last_seen = CURRENT_TIMESTAMP, last_role = excluded.last_role`
    ).bind(guildId, discordId, who.role).run();
  } catch {
  }
  return c.json({ ok: true });
});
presence.get("/:guildId/presence", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await requireAuth(c, c.env, guildId);
  if (!who || !who.isBot && who.role !== "owner" && who.role !== "admin") {
    return c.json({ error: "Forbidden" }, 403);
  }
  const limit = Math.min(parseInt(c.req.query("limit") || "200", 10) || 200, 500);
  const result = await c.env.DB.prepare(
    `SELECT p.discord_id, p.last_seen, p.last_role, u.static, u.discord_username
     FROM user_presence p
     LEFT JOIN users u ON u.discord_id = p.discord_id AND u.guild_id = p.guild_id
     WHERE p.guild_id = ?
     ORDER BY p.last_seen DESC
     LIMIT ?`
  ).bind(guildId, limit).all();
  const now = Date.now();
  const rows = await enrichMany(c.env, result.results, "discord_id");
  const users2 = rows.map((r) => ({
    ...r,
    online: now - seenMs(r.last_seen) <= ONLINE_SECONDS * 1e3
  }));
  return c.json({
    users: users2,
    online_count: users2.filter((u) => u.online).length,
    online_seconds: ONLINE_SECONDS,
    server_time: new Date(now).toISOString()
  });
});
var presenceRoutes = presence;

// workers/api/src/contract-activation.ts
var PERSONAL_CONTRACT_TYPES = /* @__PURE__ */ new Set(["\u0442\u044E\u043D\u0438\u043D\u0433", "\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B"]);
var NON_ACTIVATABLE_TYPES = /* @__PURE__ */ new Set([
  "\u0430\u043A\u0442\u0438\u0432\u0430\u0446\u0438\u044F",
  "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0434\u043E\u0431\u044B\u0447\u0430",
  "\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-wn",
  "\u0430\u0433\u0438\u0442\u0430\u0446\u0438\u0438-\u043C\u0430\u0440\u043A\u0435\u0442\u043F\u043B\u0435\u0439\u0441"
]);
function isActivatable(type) {
  return !NON_ACTIVATABLE_TYPES.has(type);
}
var COOLDOWN_SECONDS = {
  "\u0442\u044E\u043D\u0438\u043D\u0433": 2 * 3600,
  "\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B": 1 * 3600 + 30 * 60
};
var DEFAULT_COOLDOWN_SECONDS = 24 * 3600;
function activationScope(contractType) {
  return PERSONAL_CONTRACT_TYPES.has(contractType) ? "personal" : "government";
}
function cooldownSeconds(contractType) {
  return COOLDOWN_SECONDS[contractType] ?? DEFAULT_COOLDOWN_SECONDS;
}
function cooldownUntil(contractType, completedAt) {
  return new Date(Date.parse(completedAt) + cooldownSeconds(contractType) * 1e3).toISOString();
}
function remainingSeconds(iso, now = Date.now()) {
  if (!iso) return 0;
  const ms = Date.parse(iso) - now;
  return Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 1e3) : 0;
}
var SET_ACTIVATION_CHANNEL = "contracts_activation_channel_id";
var SET_ACTIVATION_PING_ROLE = "contracts_activation_ping_role_id";
var SET_ACTIVATION_AUTO = "contracts_activation_auto_notify";
var SET_ACTIVATION_INTERVAL = "contracts_activation_interval_min";
var SET_CD_CHANNEL = "contracts_cd_notify_channel_id";
var SET_CD_ROLE = "contracts_cd_notify_role_id";
var ACTIVATION_SETTING_KEYS = [
  SET_ACTIVATION_CHANNEL,
  SET_ACTIVATION_PING_ROLE,
  SET_ACTIVATION_AUTO,
  SET_ACTIVATION_INTERVAL,
  SET_CD_CHANNEL,
  SET_CD_ROLE
];

// workers/api/src/routes/contract-activations.ts
var activations = new Hono2();
var CONTRACT_TYPES = Object.keys(CONTRACT_TYPE_LABELS).filter(isActivatable);
function label(type) {
  return CONTRACT_TYPE_LABELS[type] || type;
}
function fmtDuration(seconds) {
  if (seconds <= 0) return "\u0413\u043E\u0442\u043E\u0432\u043E";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds % 3600 / 60);
  const s = seconds % 60;
  const parts = [];
  if (h) parts.push(`${h}\u0447`);
  if (m) parts.push(`${m}\u043C`);
  if (s || !parts.length) parts.push(`${s}\u0441`);
  return parts.join(" ");
}
async function sendDiscordChannel(env, channelId, payload) {
  if (!/^\d+$/.test(channelId) || !env.DISCORD_BOT_TOKEN) return false;
  try {
    const r = await fetch(`${env.DISCORD_API_ENDPOINT}/channels/${channelId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    if (!r.ok) {
      console.warn("[activations] channel post failed", r.status);
      return false;
    }
    return true;
  } catch (e) {
    console.warn("[activations] channel post error", e);
    return false;
  }
}
async function sendDiscordDm(env, discordId, payload) {
  if (!/^\d+$/.test(discordId) || !env.DISCORD_BOT_TOKEN) return false;
  try {
    const dm = await fetch(`${env.DISCORD_API_ENDPOINT}/users/@me/channels`, {
      method: "POST",
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ recipient_id: discordId })
    });
    if (!dm.ok) {
      console.warn("[activations] DM channel open failed", dm.status);
      return false;
    }
    const ch = await dm.json();
    return sendDiscordChannel(env, ch.id, payload);
  } catch (e) {
    console.warn("[activations] DM error", e);
    return false;
  }
}
function embedPayload(opts) {
  const payload = {
    embeds: [{
      title: clip(opts.title, 256),
      description: clip(opts.description, 4e3),
      color: opts.color ?? 10189823,
      fields: (opts.fields || []).map((f) => ({
        name: clip(f.name, 256),
        value: clip(f.value || "\u2014", 1e3),
        inline: !!f.inline
      })),
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    }]
  };
  if (opts.content) payload.content = clip(opts.content, 1900);
  return payload;
}
async function notifyActivation(env, guildId, row) {
  const scope = row.scope;
  const title = label(row.contract_type);
  const payload = embedPayload({
    title: scope === "personal" ? `\u{1F7E2} \u041B\u0438\u0447\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442: ${title}` : `\u{1F7E2} \u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0430\u043A\u0442\u0438\u0432\u0435\u043D: ${title}`,
    description: scope === "personal" ? "\u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u043D. \u041C\u043E\u0436\u043D\u043E \u043F\u0440\u0438\u0441\u0442\u0443\u043F\u0430\u0442\u044C \u043A \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u044E." : "\u0413\u043E\u0441-\u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0430\u043A\u0442\u0438\u0432\u0435\u043D. \u041C\u043E\u0436\u043D\u043E \u043F\u0440\u0438\u0441\u0442\u0443\u043F\u0430\u0442\u044C \u043A \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u044E.",
    color: 3066993,
    fields: [
      { name: "\u0422\u0438\u043F", value: title, inline: true },
      { name: "\u041A\u0442\u043E \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u043B", value: row.activated_by ? `<@${row.activated_by}>` : "\u2014", inline: true }
    ]
  });
  if (scope === "personal") {
    return row.discord_id ? sendDiscordDm(env, String(row.discord_id), payload) : false;
  }
  let channelId = (await getSetting(env, guildId, SET_ACTIVATION_CHANNEL)).trim();
  if (!channelId) channelId = (await getSetting(env, guildId, SET_CD_CHANNEL)).trim();
  const roleId = (await getSetting(env, guildId, SET_ACTIVATION_PING_ROLE)).trim();
  if (roleId && /^\d+$/.test(roleId)) {
    payload.content = `<@&${roleId}>`;
  }
  return sendDiscordChannel(env, channelId, payload);
}
async function notifyCompleted(env, guildId, row) {
  const title = label(row.contract_type);
  const payload = embedPayload({
    title: `\u2705 \u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D: ${title}`,
    description: `\u041E\u0442\u043A\u0430\u0442: ${fmtDuration(cooldownSeconds(row.contract_type))}.`,
    color: 3447003,
    fields: [
      { name: "\u0422\u0438\u043F", value: title, inline: true },
      { name: "\u041A\u0442\u043E \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u043B", value: row.completed_by ? `<@${row.completed_by}>` : "\u2014", inline: true }
    ]
  });
  if (row.scope === "personal") {
    return row.discord_id ? sendDiscordDm(env, String(row.discord_id), payload) : false;
  }
  const channelId = (await getSetting(env, guildId, SET_CD_CHANNEL)).trim() || (await getSetting(env, guildId, SET_ACTIVATION_CHANNEL)).trim();
  const roleId = (await getSetting(env, guildId, SET_CD_ROLE)).trim();
  if (roleId && /^\d+$/.test(roleId)) payload.content = `<@&${roleId}>`;
  return sendDiscordChannel(env, channelId, payload);
}
async function notifyCooldownDone(env, guildId, row) {
  const title = label(row.contract_type);
  const payload = embedPayload({
    title: `\u2705 \u041A\u0414 \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D: ${title}`,
    description: "\u041E\u0442\u043A\u0430\u0442 \u0437\u0430\u043A\u043E\u043D\u0447\u0435\u043D. \u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0443\u0431\u0440\u0430\u043D \u0438\u0437 \u0441\u043F\u0438\u0441\u043A\u0430 \u0430\u043A\u0442\u0438\u0432\u043D\u044B\u0445 \u0438 \u043E\u0442\u043A\u0430\u0442\u043E\u0432.",
    color: 3066993,
    fields: [{ name: "\u0422\u0438\u043F", value: title, inline: true }]
  });
  if (row.scope === "personal") {
    return row.discord_id ? sendDiscordDm(env, String(row.discord_id), payload) : false;
  }
  const channelId = (await getSetting(env, guildId, SET_CD_CHANNEL)).trim() || (await getSetting(env, guildId, SET_ACTIVATION_CHANNEL)).trim();
  const roleId = (await getSetting(env, guildId, SET_CD_ROLE)).trim();
  if (roleId && /^\d+$/.test(roleId)) payload.content = `<@&${roleId}>`;
  return sendDiscordChannel(env, channelId, payload);
}
function shape(row) {
  const left = row.status === "completed" ? remainingSeconds(row.cooldown_until) : 0;
  return {
    ...row,
    contract_label: label(row.contract_type),
    cooldown_seconds: cooldownSeconds(row.contract_type),
    remaining_seconds: left,
    remaining_text: fmtDuration(left),
    is_cooldown: left > 0
  };
}
async function readRow(env, guildId, id) {
  return await env.DB.prepare("SELECT * FROM contract_activations WHERE guild_id = ? AND id = ?").bind(guildId, id).first();
}
activations.get("/:guildId/contract-activations", async (c) => {
  const guildId = c.req.param("guildId");
  const who = await requireAuth(c, c.env, guildId);
  if (!who) return c.json({ error: "Forbidden" }, 403);
  const status = c.req.query("status") || "";
  const rows = await c.env.DB.prepare(
    `SELECT * FROM contract_activations
      WHERE guild_id = ? ${status ? "AND status = ?" : ""}
      ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END,
               COALESCE(completed_at, activated_at) DESC
      LIMIT 200`
  ).bind(...status ? [guildId, status] : [guildId]).all();
  const mine = who.role === "user" || who.role === "recruiter";
  const now = Date.now();
  const items = (rows.results || []).filter((r) => r.status === "active" || r.cooldown_until && Date.parse(r.cooldown_until) > now).filter((r) => !mine || r.scope === "personal" && r.discord_id === who.discord_id).map(shape);
  return c.json({ activations: items, config: publicConfig() });
});
activations.get("/:guildId/contract-activations/config", async (c) => {
  const guildId = c.req.param("guildId");
  if (!await requireAuth(c, c.env, guildId)) return c.json({ error: "Forbidden" }, 403);
  const settings = {};
  for (const key of ACTIVATION_SETTING_KEYS) settings[key] = await getSetting(c.env, guildId, key);
  return c.json({ ...publicConfig(), settings });
});
function publicConfig() {
  const cooldowns = {};
  for (const type of CONTRACT_TYPES) cooldowns[type] = cooldownSeconds(type);
  return {
    contract_types: CONTRACT_TYPES.map((type) => ({
      type,
      label: label(type),
      scope: activationScope(type),
      cooldown_seconds: cooldownSeconds(type)
    })),
    cooldowns,
    personal_types: CONTRACT_TYPES.filter((t) => activationScope(t) === "personal").map((t) => ({
      type: t,
      label: label(t),
      scope: "personal",
      cooldown_seconds: cooldownSeconds(t)
    }))
  };
}
async function canManage(c, env, guildId) {
  const who = await getAuth(c, env);
  if (!who) return { ok: false, who: null };
  if (who.isBot || who.role === "owner" || who.role === "admin") return { ok: true, who };
  return { ok: false, who };
}
activations.post("/:guildId/contract-activations/activate", async (c) => {
  const guildId = c.req.param("guildId");
  const { ok, who } = await canManage(c, c.env, guildId);
  if (!ok) {
    const caller4 = await requireAuth(c, c.env, guildId);
    if (!caller4 || caller4.role !== "user") return c.json({ error: "Forbidden" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const contractType = String(body?.contract_type || "").trim();
  if (!CONTRACT_TYPES.includes(contractType)) return c.json({ error: "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0442\u0438\u043F \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u0430" }, 400);
  const scope = activationScope(contractType);
  const caller3 = who || await getAuth(c, c.env);
  let discordId = scope === "personal" ? caller3?.isBot && body?.discord_id ? String(body.discord_id) : caller3?.discord_id || null : null;
  if (scope === "personal" && !/^\d+$/.test(discordId || "")) {
    return c.json({ error: "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u0430" }, 400);
  }
  const existing = await c.env.DB.prepare(
    `SELECT id FROM contract_activations
      WHERE guild_id = ? AND contract_type = ? AND status = 'active'
        AND ${discordId ? "discord_id = ?" : "discord_id IS NULL"}
      LIMIT 1`
  ).bind(...discordId ? [guildId, contractType, discordId] : [guildId, contractType]).first();
  if (existing) return c.json({ error: "\u042D\u0442\u043E\u0442 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0443\u0436\u0435 \u0430\u043A\u0442\u0438\u0432\u0435\u043D", id: existing.id }, 409);
  const actor = discordId || "system";
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const result = await c.env.DB.prepare(
    `INSERT INTO contract_activations
       (guild_id, contract_type, scope, discord_id, status, activated_at, activated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)`
  ).bind(
    guildId,
    contractType,
    scope,
    discordId,
    nowIso,
    String(actor),
    nowIso,
    nowIso
  ).run();
  const id = Number(result.meta?.last_row_id || 0);
  const row = await readRow(c.env, guildId, id);
  await writeActionLog(c.env, guildId, {
    action: "contract_activated",
    entity_type: "contract_activation",
    entity_id: id,
    actor_discord_id: String(actor),
    details: { contract_type: contractType, scope, discord_id: discordId }
  });
  const notified = await notifyActivation(c.env, guildId, row);
  if (row) {
    await c.env.DB.prepare(
      "UPDATE contract_activations SET last_notified_at = ?, notify_count = 1, updated_at = ? WHERE id = ?"
    ).bind(nowIso, nowIso, row.id).run();
  }
  return c.json({ activation: row ? shape(row) : null, notified });
});
activations.post("/:guildId/contract-activations/submit-personal", async (c) => {
  const guildId = c.req.param("guildId");
  const caller3 = await requireAuth(c, c.env, guildId);
  if (!caller3) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json().catch(() => ({}));
  const contractType = String(body?.contract_type || "").trim();
  if (activationScope(contractType) !== "personal") {
    return c.json({ error: "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0442\u0438\u043F \u043B\u0438\u0447\u043D\u043E\u0433\u043E \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u0430" }, 400);
  }
  const discordId = caller3.isBot && body?.discord_id ? String(body.discord_id) : caller3.discord_id;
  if (!discordId || !/^\d+$/.test(discordId)) {
    return c.json({ error: "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u0430" }, 400);
  }
  const existing = await c.env.DB.prepare(
    `SELECT * FROM contract_activations
      WHERE guild_id = ? AND contract_type = ? AND status = 'active' AND discord_id = ?
      ORDER BY activated_at DESC LIMIT 1`
  ).bind(guildId, contractType, discordId).first();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const until = cooldownUntil(contractType, nowIso);
  let row;
  if (existing) {
    if (existing.discord_id !== discordId) {
      return c.json({ error: "\u041B\u0438\u0447\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u043C\u043E\u0436\u0435\u0442 \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u0442\u044C \u0442\u043E\u043B\u044C\u043A\u043E \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0432\u0448\u0438\u0439 \u0435\u0433\u043E \u0438\u0433\u0440\u043E\u043A" }, 403);
    }
    await c.env.DB.prepare(
      `UPDATE contract_activations
         SET status = 'completed', completed_at = ?, completed_by = ?, cooldown_until = ?,
             notified_done = 0, updated_at = ?
       WHERE id = ?`
    ).bind(nowIso, discordId, until, nowIso, existing.id).run();
    row = await readRow(c.env, guildId, existing.id);
  } else {
    const result = await c.env.DB.prepare(
      `INSERT INTO contract_activations
         (guild_id, contract_type, scope, discord_id, status, activated_at, activated_by,
          completed_at, completed_by, cooldown_until, notified_done, created_at, updated_at)
       VALUES (?, ?, 'personal', ?, 'completed', ?, ?, ?, ?, ?, 0, ?, ?)`
    ).bind(guildId, contractType, discordId, nowIso, discordId, nowIso, discordId, until, nowIso, nowIso).run();
    row = await readRow(c.env, guildId, Number(result.meta?.last_row_id || 0));
  }
  await writeActionLog(c.env, guildId, {
    action: "contract_completed",
    entity_type: "contract_activation",
    entity_id: row?.id ?? 0,
    actor_discord_id: discordId,
    details: { contract_type: contractType, scope: "personal", cooldown_until: until, via: "site" }
  });
  const notified = await notifyCompleted(c.env, guildId, row);
  return c.json({ activation: row ? shape(row) : null, notified });
});
activations.post("/:guildId/contract-activations/complete", async (c) => {
  const guildId = c.req.param("guildId");
  const { ok, who } = await canManage(c, c.env, guildId);
  if (!ok) {
    const caller4 = await requireAuth(c, c.env, guildId);
    if (!caller4 || caller4.role !== "user") return c.json({ error: "Forbidden" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const caller3 = who || await getAuth(c, c.env);
  const actorId = caller3?.isBot && body?.discord_id ? String(body.discord_id) : caller3?.discord_id;
  let row = null;
  if (body?.id) row = await readRow(c.env, guildId, Number(body.id));
  if (!row && body?.contract_type) {
    const type = String(body.contract_type);
    const targetUser = actorId || null;
    row = await c.env.DB.prepare(
      `SELECT * FROM contract_activations
        WHERE guild_id = ? AND contract_type = ? AND status = 'active'
          AND ${targetUser ? "discord_id = ?" : "discord_id IS NULL"}
        ORDER BY activated_at DESC LIMIT 1`
    ).bind(...targetUser ? [guildId, type, targetUser] : [guildId, type]).first();
  }
  if (!row) return c.json({ error: "\u0410\u043A\u0442\u0438\u0432\u043D\u0430\u044F \u0437\u0430\u043F\u0438\u0441\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430" }, 404);
  if (row.scope === "personal" && row.discord_id !== actorId) {
    return c.json({ error: "\u041B\u0438\u0447\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u043C\u043E\u0436\u0435\u0442 \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u0442\u044C \u0442\u043E\u043B\u044C\u043A\u043E \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0432\u0448\u0438\u0439 \u0435\u0433\u043E \u0438\u0433\u0440\u043E\u043A" }, 403);
  }
  if (row.scope !== "personal" && !ok) return c.json({ error: "Forbidden" }, 403);
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const until = cooldownUntil(row.contract_type, nowIso);
  await c.env.DB.prepare(
    `UPDATE contract_activations
       SET status = 'completed', completed_at = ?, completed_by = ?, cooldown_until = ?,
           notified_done = 0, updated_at = ?
     WHERE id = ?`
  ).bind(nowIso, String(actorId || "system"), until, nowIso, row.id).run();
  const updated = await readRow(c.env, guildId, row.id);
  await writeActionLog(c.env, guildId, {
    action: "contract_completed",
    entity_type: "contract_activation",
    entity_id: row.id,
    actor_discord_id: String(caller3?.discord_id || ""),
    details: { contract_type: row.contract_type, cooldown_until: until }
  });
  const notified = await notifyCompleted(c.env, guildId, updated);
  return c.json({ activation: updated ? shape(updated) : null, notified });
});
activations.post("/:guildId/contract-activations/remind", async (c) => {
  const guildId = c.req.param("guildId");
  if (!(await canManage(c, c.env, guildId)).ok) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json().catch(() => ({}));
  const row = await readRow(c.env, guildId, Number(body?.id));
  if (!row) return c.json({ error: "\u0417\u0430\u043F\u0438\u0441\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430" }, 404);
  const notified = await notifyActivation(c.env, guildId, row);
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  await c.env.DB.prepare(
    "UPDATE contract_activations SET last_notified_at = ?, notify_count = notify_count + 1, updated_at = ? WHERE id = ?"
  ).bind(nowIso, nowIso, row.id).run();
  return c.json({ notified });
});
async function canChangeCooldown(c, env, row, body) {
  const who = await getAuth(c, env);
  if (!who) return false;
  const actorId = who.isBot && body?.discord_id ? String(body.discord_id) : who.discord_id;
  if (row.scope === "personal") return row.discord_id === actorId;
  return who.isBot || who.role === "owner" || who.role === "admin";
}
activations.post("/:guildId/contract-activations/edit-cooldown", async (c) => {
  const guildId = c.req.param("guildId");
  const body = await c.req.json().catch(() => ({}));
  const row = await readRow(c.env, guildId, Number(body?.id));
  if (!row) return c.json({ error: "\u0417\u0430\u043F\u0438\u0441\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430" }, 404);
  if (!await canChangeCooldown(c, c.env, row, body)) {
    return c.json({ error: "\u041C\u0435\u043D\u044F\u0442\u044C \u044D\u0442\u043E \u041A\u0414 \u043C\u043E\u0436\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0432\u0448\u0438\u0439 \u0435\u0433\u043E \u0438\u0433\u0440\u043E\u043A" }, 403);
  }
  const hours = Number(body?.hours ?? 0);
  const minutes = Number(body?.minutes ?? 0);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours < 0 || minutes < 0 || hours === 0 && minutes === 0) {
    return c.json({ error: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0447\u0430\u0441\u044B \u0438/\u0438\u043B\u0438 \u043C\u0438\u043D\u0443\u0442\u044B \u0431\u043E\u043B\u044C\u0448\u0435 \u043D\u0443\u043B\u044F" }, 400);
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const until = new Date(Date.now() + (hours * 3600 + minutes * 60) * 1e3).toISOString();
  await c.env.DB.prepare(
    `UPDATE contract_activations
       SET cooldown_until = ?, notified_done = 0, completed_at = COALESCE(completed_at, ?), updated_at = ?
     WHERE id = ?`
  ).bind(until, nowIso, nowIso, row.id).run();
  const who = await getAuth(c, c.env);
  await writeActionLog(c.env, guildId, {
    action: "contract_cooldown_edited",
    entity_type: "contract_activation",
    entity_id: row.id,
    actor_discord_id: who?.discord_id || null,
    details: { contract_type: row.contract_type, hours, minutes, cooldown_until: until }
  });
  const updated = await readRow(c.env, guildId, row.id);
  return c.json({ activation: updated ? shape(updated) : null });
});
activations.post("/:guildId/contract-activations/reset", async (c) => {
  const guildId = c.req.param("guildId");
  const body = await c.req.json().catch(() => ({}));
  const row = await readRow(c.env, guildId, Number(body?.id));
  if (!row) return c.json({ error: "\u0417\u0430\u043F\u0438\u0441\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430" }, 404);
  if (!await canChangeCooldown(c, c.env, row, body)) {
    return c.json({ error: "\u0421\u0431\u0440\u0430\u0441\u044B\u0432\u0430\u0442\u044C \u044D\u0442\u043E \u041A\u0414 \u043C\u043E\u0436\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0432\u0448\u0438\u0439 \u0435\u0433\u043E \u0438\u0433\u0440\u043E\u043A" }, 403);
  }
  const who = await getAuth(c, c.env);
  await writeActionLog(c.env, guildId, {
    action: "contract_cooldown_reset",
    entity_type: "contract_activation",
    entity_id: row.id,
    actor_discord_id: who?.discord_id || null,
    details: { contract_type: row.contract_type }
  });
  const notified = await notifyCooldownDone(c.env, guildId, row);
  await c.env.DB.prepare("DELETE FROM contract_activations WHERE id = ?").bind(row.id).run();
  return c.json({ activation: null, notified });
});
var contractActivationRoutes = activations;

// workers/api/src/routes/promotions.ts
var promos = new Hono2();
var RANK2 = { user: 1, recruiter: 2, admin: 3, owner: 4 };
var PROMO_CREDIT_TYPES = /* @__PURE__ */ new Set([
  "\u0434\u0430\u0440\u044B-\u043C\u043E\u0440\u044F",
  "\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0441\u0434\u0430\u0447\u0430",
  "\u0442\u043E\u0432\u0430\u0440\u044B",
  "\u0430\u0442\u0435\u043B\u044C\u0435",
  "\u0442\u044E\u043D\u0438\u043D\u0433",
  "\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B"
]);
function roleOf2(caller3) {
  if (!caller3) return "";
  if (caller3.user_type === "owner" || caller3.role === "owner") return "owner";
  return caller3.role || "user";
}
function isStaff3(caller3, guildId) {
  if (!caller3) return false;
  if (caller3.isBot) return true;
  const role = roleOf2(caller3);
  if (role === "owner") return true;
  return (RANK2[role] || 0) >= RANK2.recruiter && caller3.guild_id === guildId;
}
async function enrich2(env, discordId) {
  if (!discordId) return null;
  try {
    const r = await fetch(`${env.DISCORD_API_ENDPOINT}/users/${discordId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }
    });
    if (!r.ok) throw new Error("discord");
    const u = await r.json();
    return {
      id: discordId,
      username: u.global_name || u.username,
      avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${discordId}/${u.avatar}.png?size=128` : null
    };
  } catch {
    return { id: discordId, username: null, avatar: null };
  }
}
async function currentRank(env, guildId, discordId) {
  const rows = (await env.DB.prepare(
    "SELECT id, name, role_id, sort_order FROM ranks WHERE guild_id = ? ORDER BY sort_order ASC"
  ).bind(guildId).all()).results;
  const u = await env.DB.prepare(
    "SELECT current_rank_id FROM users WHERE guild_id = ? AND discord_id = ?"
  ).bind(guildId, discordId).first();
  let found = rows.find((r) => r.id === Number(u?.current_rank_id)) || null;
  if (!found && env.DISCORD_BOT_TOKEN) {
    try {
      const mr = await fetch(
        `${env.DISCORD_API_ENDPOINT}/guilds/${guildId}/members/${discordId}`,
        { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } }
      );
      if (mr.ok) {
        const m = await mr.json();
        const roles = new Set(m.roles || []);
        found = [...rows].reverse().find((r) => !!r.role_id && roles.has(r.role_id)) || null;
      }
    } catch {
    }
  }
  return found;
}
async function userTotals(env, guildId, discordId) {
  const u = await env.DB.prepare(
    `SELECT current_rank_id, family_total, tuning_total
     FROM users WHERE guild_id = ? AND discord_id = ?`
  ).bind(guildId, discordId).first();
  return {
    current_rank_id: u?.current_rank_id ?? null,
    family_total: Number(u?.family_total || 0),
    tuning_total: Number(u?.tuning_total || 0)
  };
}
function isAdminOnly(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) && n > 1e6;
}
function reqOrNull2(value) {
  return isAdminOnly(value) ? null : value === void 0 || value === null ? null : Number(value);
}
async function progress(env, guildId, discordId) {
  const ranks2 = (await env.DB.prepare(
    "SELECT id, name, role_id, sort_order FROM ranks WHERE guild_id = ? ORDER BY sort_order ASC"
  ).bind(guildId).all()).results;
  const cur = await currentRank(env, guildId, discordId);
  const idx = cur ? ranks2.findIndex((r) => r.id === cur.id) : -1;
  const next = idx >= 0 ? ranks2[idx + 1] : null;
  const totals = await userTotals(env, guildId, discordId);
  const mainReq = next ? await env.DB.prepare(
    "SELECT family_contracts, admin_only FROM rank_requirements_main WHERE rank_from = ? AND rank_to = ?"
  ).bind(cur.id, next.id).first() : null;
  const altReq = next ? await env.DB.prepare(
    "SELECT family_contracts, tuning_contracts, admin_only FROM rank_requirements_alt WHERE rank_from = ? AND rank_to = ?"
  ).bind(cur.id, next.id).first() : null;
  const adminOnly = !!Number(mainReq?.admin_only || 0) || !!Number(altReq?.admin_only || 0) || isAdminOnly(mainReq?.family_contracts) || isAdminOnly(altReq?.family_contracts) || isAdminOnly(altReq?.tuning_contracts);
  return {
    rank: cur?.name || null,
    rank_id: cur?.id || null,
    next_rank: next?.name || null,
    next_rank_id: adminOnly ? null : next?.id ?? null,
    admin_only: adminOnly,
    ladder: ranks2,
    family_have: totals.family_total,
    family_need: adminOnly ? null : reqOrNull2(mainReq?.family_contracts),
    personal_have: totals.tuning_total,
    personal_need: adminOnly ? null : reqOrNull2(altReq?.tuning_contracts),
    alt_family_need: adminOnly ? null : reqOrNull2(altReq?.family_contracts)
  };
}
async function credits(env, guildId, discordId) {
  const rows = (await env.DB.prepare(
    `SELECT pc.id, pc.external_id, pc.credit_day, pc.credit_kind, pc.contract_type,
            pc.contract_id, c.price AS c_price, c.created_at AS c_created,
            c.screenshot_url AS c_shot, c.status AS c_status,
            c.details AS c_details, c.nickname AS c_nickname
     FROM promotion_credits pc
     LEFT JOIN contracts c ON c.guild_id = pc.guild_id AND c.id = pc.contract_id
     WHERE pc.guild_id = ? AND pc.discord_id = ? AND COALESCE(pc.voided, 0) = 0
       AND pc.contract_type IN ('\u0434\u0430\u0440\u044B-\u043C\u043E\u0440\u044F', '\u043C\u0435\u0442\u0430\u043B\u043B\u0443\u0440\u0433\u0438\u044F-\u0441\u0434\u0430\u0447\u0430', '\u0442\u043E\u0432\u0430\u0440\u044B', '\u0430\u0442\u0435\u043B\u044C\u0435', '\u0442\u044E\u043D\u0438\u043D\u0433', '\u043A\u0443\u0440\u044C\u0435\u0440-\u0435\u0434\u044B')
       AND c.status = 'approved' AND c.deleted_at IS NULL
     ORDER BY pc.credit_day DESC, pc.id DESC`
  ).bind(guildId, discordId).all()).results;
  return rows.map((r) => ({
    id: r.id,
    contract_id: r.contract_id,
    day: r.credit_day,
    kind: r.credit_kind,
    type: r.contract_type,
    price: r.c_price ?? 0,
    created_at: r.c_created || r.credit_day,
    screenshot_url: r.c_shot || null,
    status: r.c_status || "approved",
    nickname: r.c_nickname || null,
    details: r.c_details || null
  }));
}
async function decorate(env, row, withNav = false) {
  const [applicant, taker, reviewer, creditRows] = await Promise.all([
    enrich2(env, row.discord_id),
    enrich2(env, row.taken_by),
    enrich2(env, row.reviewed_by),
    credits(env, row.guild_id, row.discord_id)
  ]);
  let snapshot = [];
  try {
    const parsed = JSON.parse(row.contracts_json || "[]");
    if (Array.isArray(parsed)) {
      snapshot = parsed.filter((x) => PROMO_CREDIT_TYPES.has(String(x?.type || x?.contract_type || "")));
    }
  } catch {
  }
  const base = {
    ...row,
    applicant,
    taker,
    reviewer,
    from_rank_name: row.from_rank || null,
    to_rank_name: row.to_rank || null,
    credits: snapshot.length ? snapshot : creditRows
  };
  if (withNav) {
    const order2 = await env.DB.prepare(
      `SELECT id FROM promotion_reports WHERE guild_id = ? ORDER BY created_at DESC, id DESC`
    ).bind(row.guild_id).all();
    const ids = (order2.results || []).map((r) => Number(r.id));
    const i = ids.indexOf(Number(row.id));
    base.prev_id = i >= 0 ? ids[i - 1] ?? null : null;
    base.next_id = i >= 0 ? ids[i + 1] ?? null : null;
  }
  return base;
}
function rankNames(rows) {
  return Object.fromEntries(rows.map((r) => [Number(r.id), r.name]));
}
async function namesFor(env, guildId) {
  const rows = (await env.DB.prepare(
    "SELECT id, name FROM ranks WHERE guild_id = ?"
  ).bind(guildId).all()).results;
  return rankNames(rows);
}
async function postDecisionLog(env, guildId, approved, id, row, names, reviewer, reason) {
  await postLogEmbed(env, guildId, {
    title: approved ? "\u2705 \u041F\u043E\u0432\u044B\u0448\u0435\u043D\u0438\u0435 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u043E" : "\u274C \u041F\u043E\u0432\u044B\u0448\u0435\u043D\u0438\u0435 \u043E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u043E",
    description: `\u041E\u0442\u0447\u0451\u0442 #${id}
\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C: <@${row.discord_id}>
\u0420\u0435\u0448\u0435\u043D\u0438\u0435: <@${reviewer || "?"}>${reason ? `
\u041F\u0440\u0438\u0447\u0438\u043D\u0430: ${reason}` : ""}`,
    color: approved ? 3066993 : 15158332,
    fields: [
      { name: "\u0421 \u0440\u0430\u043D\u0433\u0430", value: names[Number(row.from_rank_id)] || row.from_rank || "?", inline: true },
      { name: "\u041D\u0430 \u0440\u0430\u043D\u0433", value: names[Number(row.to_rank_id)] || row.to_rank || "?", inline: true }
    ]
  }, "promotion");
}
promos.get("/:guildId/promotion-reports", async (c) => {
  const guildId = c.req.param("guildId");
  const caller3 = await requireAuth(c, c.env, guildId);
  if (!caller3) return c.json({ error: "Forbidden" }, 403);
  const staff = isStaff3(caller3, guildId);
  const status = c.req.query("status");
  const since = c.req.query("since");
  const conditions = ["guild_id = ?"];
  const params = [guildId];
  if (!staff) {
    if (!caller3.discord_id) return c.json({ reports: [], progress: null });
    conditions.push("discord_id = ?");
    params.push(caller3.discord_id);
  }
  if (status && status !== "all") {
    conditions.push("status = ?");
    params.push(status);
  }
  if (since) {
    conditions.push("updated_at >= ?");
    params.push(since);
  }
  const rows = (await c.env.DB.prepare(
    `SELECT * FROM promotion_reports WHERE ${conditions.join(" AND ")} ORDER BY created_at DESC, id DESC LIMIT 200`
  ).bind(...params).all()).results;
  const names = await namesFor(c.env, guildId);
  const reports = await Promise.all(rows.map(async (r) => {
    const d = await decorate(c.env, r);
    return {
      ...d,
      from_rank_name: names[Number(r.from_rank_id)] || r.from_rank || null,
      to_rank_name: names[Number(r.to_rank_id)] || r.to_rank || null
    };
  }));
  const progressData = staff || !caller3.discord_id ? null : await progress(c.env, guildId, caller3.discord_id);
  return c.json({ reports, progress: progressData });
});
promos.get("/:guildId/promotion-progress", async (c) => {
  const guildId = c.req.param("guildId");
  const caller3 = await requireAuth(c, c.env, guildId);
  if (!caller3 || !caller3.discord_id) return c.json({ error: "Forbidden" }, 403);
  return c.json(await progress(c.env, guildId, caller3.discord_id));
});
promos.get("/:guildId/promotion-credits", async (c) => {
  const guildId = c.req.param("guildId");
  const caller3 = await requireAuth(c, c.env, guildId);
  if (!caller3) return c.json({ error: "Forbidden" }, 403);
  const staff = isStaff3(caller3, guildId);
  const discordId = staff ? c.req.query("discord_id") || caller3.discord_id : caller3.discord_id;
  if (!discordId) return c.json({ credits: [], totals: { family: 0, personal: 0 } });
  const rows = await credits(c.env, guildId, discordId);
  return c.json({
    credits: rows,
    totals: {
      family: rows.filter((r) => r.kind === "family").length,
      personal: rows.filter((r) => r.kind === "tuning").length
    }
  });
});
promos.get("/:guildId/promotion-reports/:id", async (c) => {
  const guildId = c.req.param("guildId");
  const caller3 = await requireAuth(c, c.env, guildId);
  if (!caller3) return c.json({ error: "Forbidden" }, 403);
  const row = await c.env.DB.prepare(
    "SELECT * FROM promotion_reports WHERE id = ? AND guild_id = ?"
  ).bind(c.req.param("id"), guildId).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  if (!isStaff3(caller3, guildId) && caller3.discord_id !== row.discord_id) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const names = await namesFor(c.env, guildId);
  const d = await decorate(c.env, row, true);
  return c.json({
    ...d,
    from_rank_name: names[Number(row.from_rank_id)] || row.from_rank || null,
    to_rank_name: names[Number(row.to_rank_id)] || row.to_rank || null
  });
});
promos.post("/:guildId/promotion-reports", async (c) => {
  const guildId = c.req.param("guildId");
  const caller3 = await getAuth(c, c.env);
  if (!caller3 || !caller3.discord_id) return c.json({ error: "\u041D\u0443\u0436\u0435\u043D Discord-\u0432\u0445\u043E\u0434" }, 403);
  if (!caller3.isBot && roleOf2(caller3) !== "owner" && caller3.guild_id !== guildId) {
    return c.json({ error: "Forbidden" }, 403);
  }
  const body = await c.req.json();
  const system = (body.system_type || "main").toLowerCase() === "alt" ? "alt" : "main";
  const discordId = caller3.discord_id;
  const active = await c.env.DB.prepare(
    `SELECT id FROM promotion_reports
     WHERE guild_id = ? AND discord_id = ? AND system_type = ? AND status = 'pending' LIMIT 1`
  ).bind(guildId, discordId, system).first();
  if (active) return c.json({ error: "\u0423 \u0442\u0435\u0431\u044F \u0443\u0436\u0435 \u0435\u0441\u0442\u044C \u043E\u0442\u0447\u0451\u0442 \u043D\u0430 \u0440\u0430\u0441\u0441\u043C\u043E\u0442\u0440\u0435\u043D\u0438\u0438." }, 409);
  await c.env.DB.prepare(
    `INSERT INTO users (discord_id, guild_id, family_total, tuning_total)
     VALUES (?, ?, 0, 0) ON CONFLICT(discord_id, guild_id) DO NOTHING`
  ).bind(discordId, guildId).run();
  const p = await progress(c.env, guildId, discordId);
  if (p.admin_only) {
    return c.json({ error: "\u042D\u0442\u043E\u0442 \u0440\u0430\u043D\u0433 \u043D\u0430\u0437\u043D\u0430\u0447\u0430\u0435\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043E\u043C (\u0440\u043E\u043B\u044C \u0432 Discord)." }, 403);
  }
  if (!p.next_rank_id || !p.rank_id) {
    return c.json({ error: "\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0439 \u0440\u0430\u043D\u0433 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u2014 \u043F\u0440\u043E\u0432\u0435\u0440\u044C \u043B\u0435\u0441\u0442\u043D\u0438\u0446\u0443 \u0440\u0430\u043D\u0433\u043E\u0432." }, 400);
  }
  const needFamily = system === "main" ? Number(p.family_need || 0) : Number(p.alt_family_need || 0);
  const needPersonal = system === "alt" ? Number(p.personal_need || 0) : 0;
  const ok = p.family_have >= needFamily && p.personal_have >= needPersonal;
  if (!ok) {
    return c.json({
      error: "\u041D\u0435\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u043E\u0432/\u0443\u0441\u043B\u043E\u0432\u0438\u0439 \u0434\u043B\u044F \u043F\u043E\u0434\u0430\u0447\u0438.",
      progress: p
    }, 400);
  }
  const creditRows = await credits(c.env, guildId, discordId);
  const snapshot = JSON.stringify(creditRows.slice(0, 200));
  const res = await c.env.DB.prepare(
    `INSERT INTO promotion_reports
      (external_id, guild_id, discord_id, from_rank, to_rank, from_rank_id, to_rank_id,
       system_type, status, have_family, need_family, have_personal, need_personal,
       contracts_json, pending_bot_sync)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, 1)`
  ).bind(
    `site:${crypto.randomUUID()}`,
    guildId,
    discordId,
    p.rank,
    p.next_rank,
    p.rank_id,
    p.next_rank_id,
    system,
    p.family_have,
    needFamily,
    p.personal_have,
    needPersonal,
    snapshot
  ).run();
  const id = Number(res.meta.last_row_id);
  await writeActionLog(c.env, guildId, {
    action: "promotion_submit",
    entity_type: "promotion_report",
    entity_id: id,
    actor_discord_id: discordId,
    reason: `${system === "main" ? "\u041E\u0441\u043D\u043E\u0432\u043D\u0430\u044F" : "\u0410\u043B\u044C\u0442\u0435\u0440\u043D\u0430\u0442\u0438\u0432\u043D\u0430\u044F"}: ${p.rank} \u2192 ${p.next_rank}`,
    details: { system_type: system, from_rank_id: p.rank_id, to_rank_id: p.next_rank_id }
  });
  return c.json({ id, ok: true, report: await decorate(
    c.env,
    await c.env.DB.prepare("SELECT * FROM promotion_reports WHERE id = ?").bind(id).first()
  ) });
});
promos.post("/:guildId/promotion-reports/:id/claim", async (c) => {
  const guildId = c.req.param("guildId");
  const caller3 = await getAuth(c, c.env);
  if (!caller3 || !isStaff3(caller3, guildId)) return c.json({ error: "Forbidden" }, 403);
  const row = await c.env.DB.prepare(
    "SELECT * FROM promotion_reports WHERE id = ? AND guild_id = ?"
  ).bind(c.req.param("id"), guildId).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  if (row.status !== "pending") return c.json({ error: "\u041E\u0442\u0447\u0451\u0442 \u0443\u0436\u0435 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u043D." }, 409);
  if (row.taken_by && row.taken_by !== caller3.discord_id && roleOf2(caller3) !== "owner") {
    return c.json({ error: "\u041E\u0442\u0447\u0451\u0442 \u0432\u0437\u044F\u0442 \u0434\u0440\u0443\u0433\u0438\u043C \u043F\u0440\u043E\u0432\u0435\u0440\u044F\u044E\u0449\u0438\u043C." }, 403);
  }
  await c.env.DB.prepare(
    `UPDATE promotion_reports SET taken_by = ?, status = 'pending', pending_bot_sync = 1,
      updated_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).bind(caller3.discord_id || null, row.id).run();
  await writeActionLog(c.env, guildId, {
    action: "promotion_claim",
    entity_type: "promotion_report",
    entity_id: row.id,
    actor_discord_id: caller3.discord_id || null
  });
  return c.json({ ok: true });
});
async function decide(c, approved) {
  const guildId = c.req.param("guildId");
  const caller3 = await getAuth(c, c.env);
  if (!caller3 || !isStaff3(caller3, guildId)) return c.json({ error: "Forbidden" }, 403);
  const row = await c.env.DB.prepare(
    "SELECT * FROM promotion_reports WHERE id = ? AND guild_id = ?"
  ).bind(c.req.param("id"), guildId).first();
  if (!row) return c.json({ error: "Not found" }, 404);
  if (row.status !== "pending") return c.json({ error: "\u041E\u0442\u0447\u0451\u0442 \u0443\u0436\u0435 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u043D." }, 409);
  if (row.taken_by && row.taken_by !== caller3.discord_id && roleOf2(caller3) !== "owner") {
    return c.json({ error: "\u041E\u0442\u0447\u0451\u0442 \u043C\u043E\u0436\u0435\u0442 \u043F\u0440\u0438\u043D\u044F\u0442\u044C \u0442\u043E\u043B\u044C\u043A\u043E \u0432\u0437\u044F\u0432\u0448\u0438\u0439 \u0435\u0433\u043E \u043F\u0440\u043E\u0432\u0435\u0440\u044F\u044E\u0449\u0438\u0439 (\u0438\u043B\u0438 \u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446)." }, 403);
  }
  let reason = "";
  if (!approved) {
    const body = await c.req.json().catch(() => ({}));
    reason = String(body.reason || "").trim().slice(0, 500);
    if (!reason) return c.json({ error: "\u0423\u043A\u0430\u0436\u0438 \u043F\u0440\u0438\u0447\u0438\u043D\u0443 \u043E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u0438\u044F." }, 400);
  }
  const status = approved ? "approved" : "rejected";
  await c.env.DB.prepare(
    `UPDATE promotion_reports SET status = ?, reason = ?, reviewed_by = ?,
      reviewed_at = CURRENT_TIMESTAMP, decision = ?, pending_bot_sync = 1,
      updated_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).bind(
    status,
    approved ? row.reason || null : reason,
    caller3.discord_id || null,
    status.toUpperCase(),
    row.id
  ).run();
  if (approved && row.to_rank_id) {
    const needFamily = Number(row.need_family || 0);
    const needPersonal = Number(row.need_personal || 0);
    await c.env.DB.prepare(
      `UPDATE users SET current_rank_id = ?,
        family_total = CASE WHEN family_total >= ? THEN family_total - ? ELSE 0 END,
        tuning_total = CASE WHEN tuning_total >= ? THEN tuning_total - ? ELSE 0 END
       WHERE guild_id = ? AND discord_id = ?`
    ).bind(
      Number(row.to_rank_id),
      needFamily,
      needFamily,
      needPersonal,
      needPersonal,
      guildId,
      row.discord_id
    ).run();
  }
  const names = await namesFor(c.env, guildId);
  await writeActionLog(c.env, guildId, {
    action: approved ? "promotion_approve" : "promotion_reject",
    entity_type: "promotion_report",
    entity_id: row.id,
    actor_discord_id: caller3.discord_id || null,
    reason: approved ? null : reason,
    details: {
      discord_id: row.discord_id,
      system_type: row.system_type || "main",
      from_rank: names[Number(row.from_rank_id)] || row.from_rank || null,
      to_rank: names[Number(row.to_rank_id)] || row.to_rank || null
    }
  });
  await postDecisionLog(
    c.env,
    guildId,
    approved,
    Number(row.id),
    row,
    names,
    caller3.discord_id || null,
    approved ? void 0 : reason
  );
  return c.json({ ok: true });
}
promos.post("/:guildId/promotion-reports/:id/approve", (c) => decide(c, true));
promos.post("/:guildId/promotion-reports/:id/reject", (c) => decide(c, false));
var promotionsRoutes = promos;

// workers/api/src/activation-cron.ts
function embed(title, description, color, content) {
  const payload = {
    embeds: [{
      title: clip(title, 256),
      description: clip(description, 4e3),
      color,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    }]
  };
  if (content) payload.content = clip(content, 1900);
  return payload;
}
async function deliver(env, row, payload, kind) {
  if (row.scope === "personal") {
    return row.discord_id ? sendDiscordDm(env, String(row.discord_id), payload) : false;
  }
  return sendDiscordChannel(env, await channelFor(env, row.guild_id, kind), payload);
}
async function pingContent(env, guildId, kind) {
  const key = kind === "cooldown" ? SET_CD_ROLE : SET_ACTIVATION_PING_ROLE;
  const role = (await getSetting(env, guildId, key)).trim();
  return /^\d+$/.test(role) ? `<@&${role}>` : void 0;
}
async function channelFor(env, guildId, kind) {
  const primary = kind === "cooldown" ? SET_CD_CHANNEL : SET_ACTIVATION_CHANNEL;
  return (await getSetting(env, guildId, primary)).trim() || (await getSetting(env, guildId, kind === "cooldown" ? SET_ACTIVATION_CHANNEL : SET_CD_CHANNEL)).trim();
}
async function runActivationSweep(env) {
  const now = Date.now();
  const rows = await env.DB.prepare(
    `SELECT * FROM contract_activations
      WHERE status = 'active'
         OR (status = 'completed' AND notified_done = 0 AND cooldown_until IS NOT NULL)
      LIMIT 500`
  ).all();
  for (const row of rows.results || []) {
    try {
      if (row.status === "completed") {
        const until = Date.parse(row.cooldown_until || "");
        if (!Number.isFinite(until) || until > now) continue;
        const label3 = contractTypeLabel(row.contract_type);
        const payload2 = embed(
          row.scope === "personal" ? `\u2705 \u041B\u0438\u0447\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D: ${label3}` : `\u2705 \u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D: ${label3}`,
          row.scope === "personal" ? "\u041E\u0442\u043A\u0430\u0442 \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D. \u041C\u043E\u0436\u043D\u043E \u0432\u0437\u044F\u0442\u044C \u043D\u043E\u0432\u044B\u0439 \u043B\u0438\u0447\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442." : "\u041E\u0442\u043A\u0430\u0442 \u0437\u0430\u0432\u0435\u0440\u0448\u0451\u043D. \u041C\u043E\u0436\u043D\u043E \u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0441\u043D\u043E\u0432\u0430.",
          3066993,
          row.scope === "personal" ? void 0 : await pingContent(env, row.guild_id, "cooldown")
        );
        const ok2 = await deliver(env, row, payload2, "cooldown");
        await env.DB.prepare("DELETE FROM contract_activations WHERE id = ?").bind(row.id).run();
        console.log(`[activations] cooldown done id=${row.id} notified=${ok2} removed`);
        continue;
      }
      const auto = (await getSetting(env, row.guild_id, SET_ACTIVATION_AUTO)).trim();
      if (auto !== "1" && auto.toLowerCase() !== "true") continue;
      const intervalMin = Number((await getSetting(env, row.guild_id, SET_ACTIVATION_INTERVAL)).trim() || "15");
      const intervalMs = Math.max(1, Number.isFinite(intervalMin) ? intervalMin : 15) * 60 * 1e3;
      const last = row.last_notified_at ? Date.parse(row.last_notified_at) : 0;
      if (last && now - last < intervalMs) continue;
      const label2 = contractTypeLabel(row.contract_type);
      const payload = embed(
        row.scope === "personal" ? `\u{1F7E2} \u041B\u0438\u0447\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0430\u043A\u0442\u0438\u0432\u0435\u043D: ${label2}` : `\u{1F7E2} \u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0430\u043A\u0442\u0438\u0432\u0435\u043D: ${label2}`,
        "\u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u0432\u0441\u0451 \u0435\u0449\u0451 \u0430\u043A\u0442\u0438\u0432\u0435\u043D. \u041D\u0435 \u0437\u0430\u0431\u0443\u0434\u044C\u0442\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C.",
        15965202,
        row.scope === "personal" ? void 0 : await pingContent(env, row.guild_id, "activation")
      );
      const ok = await deliver(env, row, payload, "activation");
      await env.DB.prepare(
        `UPDATE contract_activations
           SET last_notified_at = ?, notify_count = notify_count + 1, updated_at = ?
         WHERE id = ?`
      ).bind((/* @__PURE__ */ new Date()).toISOString(), (/* @__PURE__ */ new Date()).toISOString(), row.id).run();
      console.log(`[activations] reminder id=${row.id} notified=${ok}`);
    } catch (e) {
      console.warn("[activations] sweep row error", row.id, e);
    }
  }
}

// workers/api/src/index.ts
var app = new Hono2();
app.onError((err, c) => {
  const message2 = String(err?.message || "Internal Server Error");
  if (/free tier daily row write limit/i.test(message2)) {
    return c.json({ error: "D1: \u0434\u043D\u0435\u0432\u043D\u043E\u0439 \u043B\u0438\u043C\u0438\u0442 \u0437\u0430\u043F\u0438\u0441\u0438 \u0438\u0441\u0447\u0435\u0440\u043F\u0430\u043D. \u041F\u043E\u0432\u0442\u043E\u0440\u0438 \u043F\u043E\u0441\u043B\u0435 00:00 UTC \u0438\u043B\u0438 \u043E\u0431\u043D\u043E\u0432\u0438 \u0442\u0430\u0440\u0438\u0444." }, 503);
  }
  return c.json({ error: message2.slice(0, 300) }, 500);
});
app.use("*", cors({
  origin: ["https://sasha75077-jpg.github.io", "https://melancholia-panel.sasha75077.workers.dev", "https://botdiscord-87a.pages.dev", "http://localhost:5173"],
  credentials: true,
  // Кэш префлайта: без него браузер шлёт OPTIONS на КАЖДЫЙ запрос с
  // Authorization — при7 параллельных запросах это7 лишних соединений,
  // которые на медленном/рвущемся канале стоят минуты.
  maxAge: 86400
}));
app.get("/health", (c) => c.json({ status: "ok", timestamp: (/* @__PURE__ */ new Date()).toISOString() }));
app.get("/_relay/status", async (c) => {
  if (!c.env.SYNC_SECRET || c.req.query("secret") !== c.env.SYNC_SECRET) {
    return c.json({ error: "Forbidden" }, 403);
  }
  if (!c.env.LOCAL_RELAY) return c.json({ error: "Relay not configured" }, 503);
  const stub = c.env.LOCAL_RELAY.get(c.env.LOCAL_RELAY.idFromName("panel-agent"));
  return stub.fetch("https://relay/status");
});
app.all("/_relay", async (c) => {
  if (!c.env.SYNC_SECRET || c.req.query("secret") !== c.env.SYNC_SECRET) {
    return c.json({ error: "Forbidden" }, 403);
  }
  if (!c.env.LOCAL_RELAY) return c.json({ error: "Relay not configured" }, 503);
  const stub = c.env.LOCAL_RELAY.get(c.env.LOCAL_RELAY.idFromName("panel-agent"));
  return stub.fetch(c.req.raw);
});
app.route("/auth", authRoutes);
app.route("/guilds", guildsRoutes);
app.route("/contracts", contractsRoutes);
app.route("/users", usersRoutes);
app.route("/permissions", permissionsRoutes);
app.route("/guilds", contractsRoutes);
app.route("/guilds", usersRoutes);
app.route("/guilds", permissionsRoutes);
app.route("/guilds", logsRoutes);
app.route("/guilds", syncRoutes);
app.route("/guilds", applicationsRoutes);
app.route("/showcase", showcaseRoutes);
app.route("/prices", pricesRoutes);
app.route("/guilds", bonusRoutes);
app.route("/panels", panelsRoutes);
app.route("/guilds", ranksRoutes);
app.route("/guilds", presenceRoutes);
app.route("/guilds", contractActivationRoutes);
app.route("/guilds", promotionsRoutes);
var CORS_ORIGINS = [
  "https://sasha75077-jpg.github.io",
  "https://melancholia-panel.sasha75077.workers.dev",
  "https://botdiscord-87a.pages.dev",
  "http://localhost:5173"
];
function withCors(response, request) {
  const origin = request.headers.get("Origin") || "";
  const headers = new Headers(response.headers);
  headers.set("X-Local-Panel", "1");
  if (!CORS_ORIGINS.includes(origin)) {
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  }
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Vary", "Origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
function relayStub(env) {
  if (!env.LOCAL_RELAY) return null;
  return env.LOCAL_RELAY.get(env.LOCAL_RELAY.idFromName("panel-agent"));
}
async function relayConnected(env) {
  const stub = relayStub(env);
  if (!stub) return false;
  try {
    const response = await stub.fetch("https://relay/status");
    return response.status === 200 && Boolean((await response.json()).connected);
  } catch {
    return false;
  }
}
async function viaLocal(request, env) {
  const stub = relayStub(env);
  if (!stub || !await relayConnected(env)) return null;
  const url = new URL(request.url);
  const body = ["GET", "HEAD"].includes(request.method.toUpperCase()) ? "" : await request.text();
  const response = await stub.fetch("https://relay/call", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      method: request.method,
      path: url.pathname + url.search,
      headers: Object.fromEntries(request.headers),
      body
    })
  });
  return withCors(response, request);
}
var scheduled = async (_controller, env, ctx) => {
  if (await relayConnected(env)) return;
  ctx.waitUntil(runActivationSweep(env));
};
var src_default = {
  fetch: async (request, env, ctx) => {
    const path = new URL(request.url).pathname;
    if (request.method === "OPTIONS" || path.startsWith("/_relay") || path === "/health") {
      return app.fetch(request, env, ctx);
    }
    return await viaLocal(request, env) || app.fetch(request, env, ctx);
  },
  scheduled
};
export {
  src_default as default,
  runActivationSweep
};

import type { Config } from "@/types/config/config"
import type { TransNode } from "@/types/dom"
import type { ResolvedSiteRule } from "@/utils/site-rules/resolve"
import {
  BLOCK_ATTRIBUTE,
  INLINE_ATTRIBUTE,
  PARAGRAPH_ATTRIBUTE,
  WALKED_ATTRIBUTE,
} from "@/utils/constants/dom-labels"
import { DEFAULT_WALK_BUDGET_MS, yieldToMain } from "@/utils/scheduler"
import { getDocumentSiteRule } from "@/utils/site-rules/effective"
import {
  evaluateWalkElementAccess,
  hasDirectProse,
  isDontWalkIntoAndDontTranslateAsChildElement,
  isForceBlockTagElement,
  isHTMLElement,
  isShallowBlockHTMLElement,
  isShallowInlineHTMLElement,
  isTextNode,
  isTranslatedWrapperNode,
  setNaturalTransNodeKind,
} from "./filter"
import { prepareLatexmlTextBoxes } from "./latexml-text-box"

const NON_NEWLINE_WHITESPACE_RE = /[^\S\n]/

export interface ExtractTextContentOptions {
  /**
   * Consulted for every element AFTER the translated-wrapper guard and BEFORE
   * the dont-walk guard. Returning a string substitutes it for the element's
   * whole subtree (the inline-atom placeholder); `undefined` means "extract
   * normally". The position is load-bearing: earlier and clones inside our own
   * wrappers would be re-tokenized, later and a `<math>` (a dont-walk tag) has
   * already collapsed to "".
   */
  replaceElement?: (element: HTMLElement) => string | undefined
}

export function extractTextContent(
  node: TransNode,
  config: Config,
  options: ExtractTextContentOptions = {},
): string {
  if (isTextNode(node)) {
    const text = node.textContent ?? ""
    const trimmed = text.trim()
    if (trimmed === "") return " "
    const leadingWs = text.slice(0, text.length - text.trimStart().length)
    const trailingWs = text.slice(text.trimEnd().length)
    const hasLeading = NON_NEWLINE_WHITESPACE_RE.test(leadingWs)
    const hasTrailing = NON_NEWLINE_WHITESPACE_RE.test(trailingWs)
    return (hasLeading ? " " : "") + trimmed + (hasTrailing ? " " : "")
  }

  // Handle <br> elements as line breaks
  if (isHTMLElement(node) && node.tagName === "BR") {
    return "\n"
  }

  // We already don't walk and label the element which isDontWalkIntoElement
  // for the parent element we already walk and label, if we have a notranslate element inside this parent element,
  // we should extract the text content of the parent.
  // see this issue: https://github.com/mengxi-ream/read-frog/issues/249
  // if (isDontWalkIntoButTranslateAsChildElement(node)) {
  //   return ''
  // }

  // Extension-injected translation wrappers must never feed back into the
  // source text (issue #1831 retranslation storm). Host `notranslate` elements
  // stay included per issue #249 above — only our own wrappers are skipped.
  if (isTranslatedWrapperNode(node)) {
    return ""
  }

  const replacement = options.replaceElement?.(node)
  if (replacement !== undefined) {
    return replacement
  }

  if (isDontWalkIntoAndDontTranslateAsChildElement(node, config)) {
    return ""
  }

  let text = ""
  for (let child = node.firstChild; child; child = child.nextSibling) {
    // TODO: support SVGElement in the future
    if (isTextNode(child) || isHTMLElement(child)) {
      text += extractTextContent(child, config, options)
    }
  }
  return text
}

export interface WalkResult {
  forceBlock: boolean
  isInlineNode: boolean
  /** A block node laid out in its parent's line, see `isInlineBlockContainer`. */
  isInlineBlockCard: boolean
}

export interface WalkCallbacks {
  /** Invoked for each element the walk refuses to descend into. */
  onBlockedElement?: (element: HTMLElement) => void
  /** Invoked for each open shadow root encountered during the walk. */
  onShadowRoot?: (shadowRoot: ShadowRoot) => void
  /**
   * Optional sink filled with top-level paragraph units discovered during the
   * walk (including top-level paragraphs inside shadow roots), eliminating the
   * redundant post-walk `querySelectorAll` + `closest()` full-tree pass.
   */
  topLevelParagraphs?: HTMLElement[]
  /** Invoked once upon full walk completion with `topLevelParagraphs`. */
  onTopLevelParagraphsReady?: (paragraphs: HTMLElement[]) => void
}

export interface ChunkedWalkOptions extends WalkCallbacks {
  budgetMs?: number
  /** Checked at every slice boundary; returning false aborts the walk. */
  shouldContinue?: () => boolean
}

const SKIPPED_WALK_RESULT: WalkResult = {
  forceBlock: false,
  isInlineNode: false,
  isInlineBlockCard: false,
}

interface PendingWalkWrite {
  element: HTMLElement
  walkId: string
  isParagraph: boolean
  isBlock: boolean
  isInline: boolean
  flushed: boolean
}

interface InlineChildRecord {
  element: HTMLElement
  display: string
  write: PendingWalkWrite
}

interface WalkStackFrame {
  element: HTMLElement
  computedStyle: CSSStyleDeclaration
  isBesideProse: boolean | undefined
  insideContentContainer: boolean
  withinIncludeScope: boolean
  inShadowRoot: boolean
  isChildBesideProse: boolean
  shadowChildren: Element[] | null
  shadowIdx: number
  children: ChildNode[]
  childIdx: number
  hasText: boolean
  hasSubtreeText: boolean
  hasInlineBlockCard: boolean
  inlineChildren: InlineChildRecord[]
  forceBlock: boolean
  write: PendingWalkWrite
  descendantTopLevelParagraphs: HTMLElement[]
}

function flushPendingWalkWrites(writes: PendingWalkWrite[]): void {
  for (let i = 0; i < writes.length; i++) {
    const w = writes[i]!
    const el = w.element
    if (!w.flushed) {
      el.setAttribute(WALKED_ATTRIBUTE, w.walkId)
    }
    if (w.isParagraph) {
      el.setAttribute(PARAGRAPH_ATTRIBUTE, "")
    }
    if (w.isBlock) {
      if (w.flushed && el.hasAttribute(INLINE_ATTRIBUTE)) {
        el.removeAttribute(INLINE_ATTRIBUTE)
      }
      el.setAttribute(BLOCK_ATTRIBUTE, "")
    } else if (w.isInline) {
      el.setAttribute(INLINE_ATTRIBUTE, "")
    }
    w.flushed = true
  }
  writes.length = 0
}

function isElementInsideContentContainer(element: HTMLElement): boolean {
  let current: HTMLElement | null = element.parentElement
  while (current) {
    if (current.tagName === "ARTICLE" || current.tagName === "MAIN") {
      return true
    }
    current = current.parentElement
  }
  return false
}

function createWalkFrame(
  element: HTMLElement,
  walkId: string,
  computedStyle: CSSStyleDeclaration,
  siteRule: ResolvedSiteRule,
  isBesideProse: boolean | undefined,
  parentInsideContent: boolean,
  parentWithinInclude: boolean,
  inShadowRoot: boolean,
  sliceWrites: PendingWalkWrite[],
  callbacks: WalkCallbacks,
): WalkStackFrame {
  const write: PendingWalkWrite = {
    element,
    walkId,
    isParagraph: false,
    isBlock: false,
    isInline: false,
    flushed: false,
  }
  sliceWrites.push(write)

  let shadowChildren: Element[] | null = null
  if (element.shadowRoot) {
    callbacks.onShadowRoot?.(element.shadowRoot)
    shadowChildren = [...element.shadowRoot.children]
  }

  const insideContentContainer =
    parentInsideContent || element.tagName === "ARTICLE" || element.tagName === "MAIN"
  const withinIncludeScope =
    siteRule.includeSelector === null ||
    parentWithinInclude ||
    element.matches(siteRule.includeSelector)

  return {
    element,
    computedStyle,
    isBesideProse,
    insideContentContainer,
    withinIncludeScope,
    inShadowRoot,
    isChildBesideProse: hasDirectProse(element),
    shadowChildren,
    shadowIdx: 0,
    children: [...element.childNodes],
    childIdx: 0,
    hasText: false,
    hasSubtreeText: false,
    hasInlineBlockCard: false,
    inlineChildren: [],
    forceBlock: false,
    write,
    descendantTopLevelParagraphs: [],
  }
}

function finishWalkFrame(
  frame: WalkStackFrame,
  config: Config,
  siteRule: ResolvedSiteRule,
  parent: WalkStackFrame | undefined,
  topLevelSink: HTMLElement[] | undefined,
  sliceWrites: PendingWalkWrite[],
): WalkResult {
  const { element, computedStyle } = frame
  let { inlineChildren, forceBlock } = frame

  if (frame.hasInlineBlockCard) {
    const forceInlineSel = siteRule.forceInlineNodeSelector
    inlineChildren = inlineChildren.filter((child) => {
      if (
        child.display !== "inline-block" ||
        (forceInlineSel !== null && child.element.matches(forceInlineSel))
      ) {
        return true
      }
      child.write.isInline = false
      child.write.isBlock = true
      if (child.write.flushed) {
        sliceWrites.push(child.write)
      }
      return false
    })
  }

  // The document root must never become a paragraph unit (#1991).
  const isParagraph =
    (frame.hasText || inlineChildren.length > 0) &&
    element !== element.ownerDocument.documentElement &&
    frame.withinIncludeScope

  if (isParagraph) {
    frame.write.isParagraph = true
  }

  if (topLevelSink) {
    if (frame.inShadowRoot) {
      if (isParagraph) {
        topLevelSink.push(element)
      } else if (frame.descendantTopLevelParagraphs.length > 0) {
        topLevelSink.push(...frame.descendantTopLevelParagraphs)
      }
    } else if (parent) {
      if (isParagraph) {
        parent.descendantTopLevelParagraphs.push(element)
      } else if (frame.descendantTopLevelParagraphs.length > 0) {
        parent.descendantTopLevelParagraphs.push(...frame.descendantTopLevelParagraphs)
      }
    } else {
      if (isParagraph) {
        topLevelSink.push(element)
      } else if (frame.descendantTopLevelParagraphs.length > 0) {
        topLevelSink.push(...frame.descendantTopLevelParagraphs)
      }
    }
  }

  // force block will force the current and ancestor elements to be block node
  forceBlock = forceBlock || isForceBlockTagElement(element, config)

  if (!frame.hasSubtreeText && !forceBlock) {
    if (frame.write.flushed && frame.write.isParagraph) {
      sliceWrites.push(frame.write)
    }
    setNaturalTransNodeKind(element, "none")
    return SKIPPED_WALK_RESULT
  }

  const naturalBlockNode =
    forceBlock || isShallowBlockHTMLElement(element, computedStyle, config, frame.isBesideProse)
  const naturalInlineNode =
    !naturalBlockNode &&
    isShallowInlineHTMLElement(element, computedStyle, config, frame.isBesideProse)
  const isInlineBlockCard =
    naturalBlockNode && !forceBlock && computedStyle.display === "inline-block"
  setNaturalTransNodeKind(
    element,
    isInlineBlockCard || naturalInlineNode ? "inline" : naturalBlockNode ? "block" : "none",
  )

  const siteRuleForceBlockNode =
    siteRule.forceBlockNodeSelector !== null && element.matches(siteRule.forceBlockNodeSelector)
  const siteRuleForceInlineNode =
    !forceBlock &&
    !siteRuleForceBlockNode &&
    siteRule.forceInlineNodeSelector !== null &&
    element.matches(siteRule.forceInlineNodeSelector)
  const isBlockNode =
    forceBlock || siteRuleForceBlockNode || (!siteRuleForceInlineNode && naturalBlockNode)
  const isInlineNode = !isBlockNode && (siteRuleForceInlineNode || naturalInlineNode)

  if (isBlockNode) {
    frame.write.isBlock = true
  } else if (isInlineNode) {
    frame.write.isInline = true
  }

  if (
    frame.write.flushed &&
    (frame.write.isParagraph || frame.write.isBlock || frame.write.isInline)
  ) {
    sliceWrites.push(frame.write)
  }

  return {
    forceBlock,
    isInlineNode,
    isInlineBlockCard: isInlineBlockCard && isBlockNode,
  }
}

/**
 * Iterative explicit-stack walk with strict read/write separation:
 * - Zero interleaved `setAttribute` calls during `getComputedStyle` reads
 *   (eliminates thousands of forced style recalculations on large pages).
 * - Single `getComputedStyle` per element (shared between block-check and
 *   layout classification).
 * - Bottom-up `hasSubtreeText` avoids O(N*D) `element.textContent` copies.
 * - Top-down `insideContentContainer` & `withinIncludeScope` avoid O(N*D)
 *   ancestor walks.
 */
function runIterativeWalkSync(
  rootElement: HTMLElement,
  walkId: string,
  config: Config,
  callbacks: WalkCallbacks,
): WalkResult {
  const siteRule = getDocumentSiteRule(config)
  const rootInsideContent = isElementInsideContentContainer(rootElement)
  const rootAccess = evaluateWalkElementAccess(rootElement, config, siteRule, rootInsideContent)
  if (rootAccess.blocked) {
    callbacks.onBlockedElement?.(rootElement)
    if (callbacks.topLevelParagraphs) {
      callbacks.onTopLevelParagraphsReady?.(callbacks.topLevelParagraphs)
    }
    return SKIPPED_WALK_RESULT
  }

  const rootWithinInclude =
    siteRule.includeSelector === null ||
    rootElement.parentElement?.closest(siteRule.includeSelector) !== null

  const sliceWrites: PendingWalkWrite[] = []
  const stack: WalkStackFrame[] = [
    createWalkFrame(
      rootElement,
      walkId,
      rootAccess.computedStyle,
      siteRule,
      undefined,
      rootInsideContent,
      rootWithinInclude,
      false,
      sliceWrites,
      callbacks,
    ),
  ]

  let rootResult: WalkResult = SKIPPED_WALK_RESULT

  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!

    if (frame.shadowChildren !== null && frame.shadowIdx < frame.shadowChildren.length) {
      const shadowChild = frame.shadowChildren[frame.shadowIdx++]!
      if (!isHTMLElement(shadowChild)) continue
      const access = evaluateWalkElementAccess(
        shadowChild,
        config,
        siteRule,
        frame.insideContentContainer,
      )
      if (access.blocked) {
        callbacks.onBlockedElement?.(shadowChild)
        continue
      }
      stack.push(
        createWalkFrame(
          shadowChild,
          walkId,
          access.computedStyle,
          siteRule,
          undefined,
          frame.insideContentContainer,
          frame.withinIncludeScope,
          true,
          sliceWrites,
          callbacks,
        ),
      )
      continue
    }

    if (frame.childIdx < frame.children.length) {
      const child = frame.children[frame.childIdx++]!
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.textContent?.trim()) {
          frame.hasText = true
          frame.hasSubtreeText = true
        }
        continue
      }
      if (!isHTMLElement(child)) continue

      const access = evaluateWalkElementAccess(
        child,
        config,
        siteRule,
        frame.insideContentContainer,
      )
      if (access.blocked) {
        callbacks.onBlockedElement?.(child)
        // Parity with element.textContent?.trim(): a blocked child (e.g.
        // notranslate or script) still contributes text to its parent's
        // textContent, so check it only when parent has no text yet.
        if (!frame.hasSubtreeText && child.textContent?.trim()) {
          frame.hasSubtreeText = true
        }
        continue
      }

      stack.push(
        createWalkFrame(
          child,
          walkId,
          access.computedStyle,
          siteRule,
          frame.isChildBesideProse,
          frame.insideContentContainer,
          frame.withinIncludeScope,
          false,
          sliceWrites,
          callbacks,
        ),
      )
      continue
    }

    stack.pop()
    const parent = stack[stack.length - 1]
    const result = finishWalkFrame(
      frame,
      config,
      siteRule,
      parent,
      callbacks.topLevelParagraphs,
      sliceWrites,
    )
    if (parent && !frame.inShadowRoot) {
      if (frame.hasSubtreeText) parent.hasSubtreeText = true
      parent.forceBlock = parent.forceBlock || result.forceBlock
      if (result.isInlineNode) {
        parent.inlineChildren.push({
          element: frame.element,
          display: frame.computedStyle.display,
          write: frame.write,
        })
      }
      parent.hasInlineBlockCard ||= result.isInlineBlockCard
    } else if (!parent) {
      rootResult = result
    }
  }

  flushPendingWalkWrites(sliceWrites)
  if (callbacks.topLevelParagraphs) {
    callbacks.onTopLevelParagraphsReady?.(callbacks.topLevelParagraphs)
  }
  return rootResult
}

export function walkAndLabelElement(
  element: HTMLElement,
  walkId: string,
  config: Config,
  callbacks: WalkCallbacks = {},
): WalkResult {
  prepareLatexmlTextBoxes(element, config)
  return runIterativeWalkSync(element, walkId, config, callbacks)
}

/**
 * Time-sliced variant of walkAndLabelElement: labels identically, but yields
 * to the main thread whenever a slice's budget is spent so input and
 * rendering stay responsive on huge pages (#1881). Deferred per-slice DOM
 * attribute writes eliminate interleaved style recalculations inside each
 * slice while keeping aborted walks clean at slice boundaries.
 */
export async function walkAndLabelElementChunked(
  element: HTMLElement,
  walkId: string,
  config: Config,
  options: ChunkedWalkOptions = {},
): Promise<WalkResult | null> {
  const { budgetMs = DEFAULT_WALK_BUDGET_MS, shouldContinue = () => true, ...callbacks } = options

  if (!shouldContinue()) return null
  prepareLatexmlTextBoxes(element, config)

  const siteRule = getDocumentSiteRule(config)
  const rootInsideContent = isElementInsideContentContainer(element)
  const rootAccess = evaluateWalkElementAccess(element, config, siteRule, rootInsideContent)
  if (rootAccess.blocked) {
    callbacks.onBlockedElement?.(element)
    if (callbacks.topLevelParagraphs) {
      callbacks.onTopLevelParagraphsReady?.(callbacks.topLevelParagraphs)
    }
    return SKIPPED_WALK_RESULT
  }

  const rootWithinInclude =
    siteRule.includeSelector === null ||
    element.parentElement?.closest(siteRule.includeSelector) !== null

  const sliceWrites: PendingWalkWrite[] = []
  const stack: WalkStackFrame[] = [
    createWalkFrame(
      element,
      walkId,
      rootAccess.computedStyle,
      siteRule,
      undefined,
      rootInsideContent,
      rootWithinInclude,
      false,
      sliceWrites,
      callbacks,
    ),
  ]

  let rootResult: WalkResult = SKIPPED_WALK_RESULT
  let deadline = performance.now() + budgetMs
  let enteredInSlice = 1

  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!

    if (frame.shadowChildren !== null && frame.shadowIdx < frame.shadowChildren.length) {
      if (enteredInSlice > 0 && performance.now() >= deadline) {
        flushPendingWalkWrites(sliceWrites)
        await yieldToMain()
        if (!shouldContinue()) return null
        deadline = performance.now() + budgetMs
        enteredInSlice = 0
      }

      const shadowChild = frame.shadowChildren[frame.shadowIdx++]!
      if (!isHTMLElement(shadowChild)) continue
      const access = evaluateWalkElementAccess(
        shadowChild,
        config,
        siteRule,
        frame.insideContentContainer,
      )
      if (access.blocked) {
        callbacks.onBlockedElement?.(shadowChild)
        continue
      }
      stack.push(
        createWalkFrame(
          shadowChild,
          walkId,
          access.computedStyle,
          siteRule,
          undefined,
          frame.insideContentContainer,
          frame.withinIncludeScope,
          true,
          sliceWrites,
          callbacks,
        ),
      )
      enteredInSlice++
      continue
    }

    if (frame.childIdx < frame.children.length) {
      const child = frame.children[frame.childIdx++]!
      if (child.nodeType === Node.TEXT_NODE) {
        if (child.textContent?.trim()) {
          frame.hasText = true
          frame.hasSubtreeText = true
        }
        continue
      }
      if (!isHTMLElement(child)) continue

      if (enteredInSlice > 0 && performance.now() >= deadline) {
        flushPendingWalkWrites(sliceWrites)
        await yieldToMain()
        if (!shouldContinue()) return null
        deadline = performance.now() + budgetMs
        enteredInSlice = 0
      }

      const access = evaluateWalkElementAccess(
        child,
        config,
        siteRule,
        frame.insideContentContainer,
      )
      if (access.blocked) {
        callbacks.onBlockedElement?.(child)
        if (!frame.hasSubtreeText && child.textContent?.trim()) {
          frame.hasSubtreeText = true
        }
        continue
      }

      stack.push(
        createWalkFrame(
          child,
          walkId,
          access.computedStyle,
          siteRule,
          frame.isChildBesideProse,
          frame.insideContentContainer,
          frame.withinIncludeScope,
          false,
          sliceWrites,
          callbacks,
        ),
      )
      enteredInSlice++
      continue
    }

    stack.pop()
    const parent = stack[stack.length - 1]
    const result = finishWalkFrame(
      frame,
      config,
      siteRule,
      parent,
      callbacks.topLevelParagraphs,
      sliceWrites,
    )
    if (parent && !frame.inShadowRoot) {
      if (frame.hasSubtreeText) parent.hasSubtreeText = true
      parent.forceBlock = parent.forceBlock || result.forceBlock
      if (result.isInlineNode) {
        parent.inlineChildren.push({
          element: frame.element,
          display: frame.computedStyle.display,
          write: frame.write,
        })
      }
      parent.hasInlineBlockCard ||= result.isInlineBlockCard
    } else if (!parent) {
      rootResult = result
    }
  }

  flushPendingWalkWrites(sliceWrites)
  if (callbacks.topLevelParagraphs) {
    callbacks.onTopLevelParagraphsReady?.(callbacks.topLevelParagraphs)
  }
  return rootResult
}

/**
 * Text counts as prose only when it contains a letter. Deliberately NARROWER
 * than the `.trim()` test walkNode itself uses above: a stray "·", "|", "—" or
 * a bare "2026-08-17" sitting between two block children is not text a reader
 * would miss, and treating it as prose would forfeit viewport gating on
 * exactly the flat containers #1881 was about. `\p{L}` covers Han/Hiragana/
 * Hangul and subsumes isNumericContent, whose /^[\d\s,.-]+$/ admits no letter.
 */
const OWN_PROSE_RE = /\p{L}/u

/**
 * Giant-paragraph split guard — the CONTENT counterpart to
 * `canSplitParagraphIntoDescendants`, which guards paragraph STRUCTURE.
 *
 * Splitting a giant observes its descendant paragraphs INSIDE what is really
 * one translation unit. That is free on docs.docker.com (a 203k-px <article>
 * whose own direct text is ZERO chars) and catastrophic on a Blogger post body
 * or paulgraham.com (a flat <br>-delimited container whose only labeled
 * descendants are inline <i>/<span>/<a> fragments — 8% and 1.1% of the article
 * respectively; the rest is bare text nodes that belong to no observed unit
 * and are never enqueued, while the <i> gets its own translation inserted
 * mid-sentence).
 *
 * Only DIRECT text children can be stranded. By the labeling rule above, any
 * element with a non-whitespace direct text child is itself labeled a
 * paragraph, so every deeper text node already lies inside one of the chosen
 * units. One loop over childNodes is therefore complete — and structurally
 * blind to <script>, <style>, <pre>, hidden subtrees and our own translation
 * wrappers, none of which can be a bare Text child.
 *
 * The refusal additionally requires a child that ends a run
 * (`endsParagraphRun`), i.e. that translateWalkedElement will really take its
 * run path and re-segment the container. Without one it takes the single-node
 * path and the whole giant ships as ONE request — a single node is never split
 * by length. Note this is the MIRROR-OPPOSITE precondition to the pre-wrap
 * clause in `canSplitParagraphIntoDescendants`, which refuses only when no
 * descendant ends a run; the two refusal domains are disjoint by construction.
 */
export function canSplitGiantWithoutStrandingOwnText(
  element: HTMLElement,
  config: Config,
  walkId: string,
): boolean {
  let hasOwnProse = false
  let hasRunEndingChild = false

  for (const child of element.childNodes) {
    // nodeType directly, matching walkNode above — this predicate runs inside
    // the observation gate, where the filter module may be stubbed out.
    if (child.nodeType === Node.TEXT_NODE) {
      if (!hasOwnProse && OWN_PROSE_RE.test(child.textContent ?? "")) {
        hasOwnProse = true
      }
      continue
    }
    if (!hasRunEndingChild && endsParagraphRun(child, config, walkId)) {
      hasRunEndingChild = true
    }
    if (hasOwnProse && hasRunEndingChild) return false
  }

  return !(hasOwnProse && hasRunEndingChild)
}

/**
 * Whether `child` ends a run of its paragraph's inline nodes, so
 * translateWalkedElement translates it on its own: a block node, or, in
 * translationOnly mode, a <button> this walk entered or an element holding one.
 * A walked button need not be a block: in a line of text
 * `isForceBlockTagElement` stops its tag from forcing one, as does a site rule
 * that takes BUTTON out of `forceBlockTags`, and its display decides.
 * translationOnly rebuilds a run from the provider's reply, and a reply that
 * moves the button (a Jira @mention put first in Japanese) cannot be lined up
 * with the live one again: the page would get a copy without its listeners, or
 * one button would get another's label.
 * A button the walk did not enter (excluded, hidden, notranslate) stays in its
 * run, as it always has. Bilingual mode leaves the source nodes alone, so the
 * button stays in its sentence there.
 *
 * Uses no filter-module helpers (raw DOM reads only): the observation gate
 * calls it while the filter module may be stubbed out.
 */
export function endsParagraphRun(
  child: Node,
  config: Config,
  walkId: string,
): child is HTMLElement {
  if (child.nodeType !== Node.ELEMENT_NODE) return false
  const element = child as HTMLElement
  if (element.hasAttribute(BLOCK_ATTRIBUTE)) return true
  if (config.pageTranslation.mode !== "translationOnly") return false
  const buttons = element.tagName === "BUTTON" ? [element] : element.querySelectorAll("button")
  return [...buttons].some((button) => button.getAttribute(WALKED_ATTRIBUTE) === walkId)
}

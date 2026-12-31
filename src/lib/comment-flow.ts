/** Hover-stroke draw state for the market comment reply connector. */

export type FlowDrawAction = "clear" | "wait" | "start" | "keep";

/**
 * Decide the hover highlight step.
 * A direct switch must wait until the path belongs to the new reply,
 * otherwise the draw frame is cancelled and the accent stays hidden.
 * A remeasure of the same reply keeps the stroke that is already drawn.
 */
export function flowDrawAction(input: {
  hotKey: string | null;
  pathKey: string | null;
  animatedKey: string | null;
  hasPath: boolean;
}): FlowDrawAction {
  if (!input.hotKey) return "clear";
  if (!input.hasPath || input.pathKey !== input.hotKey) return "wait";
  if (input.animatedKey === input.hotKey) return "keep";
  return "start";
}

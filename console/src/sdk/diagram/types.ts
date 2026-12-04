/** The diagram's own model. It knows lanes, nodes, sockets and links, and nothing about configuration. */

/** A node on a lane: one step of a flow. */
export interface GNode {
  id: string;
  title: string;
  /** The small line over the title, such as the event that starts the step. */
  over?: string;
  /** The line under the title. The active lens decides what it says. */
  sub?: string;
  subTone?: 'ok' | 'warn';
  /** A corner mark: changed, warning or problem. */
  mark?: 'changed' | 'warn' | 'bad';
  lane: string;
  /** A person may drag this node to another lane. */
  movable?: boolean;
  /** Tooltip on the grip of a movable node. */
  moveTip?: string;
  label?: string;
}

/** A socket in the bay under the lanes: something the nodes plug into, such as a provider. */
export interface GSocket {
  id: string;
  title: string;
  value: string;
  off?: boolean;
  mark?: 'changed' | 'warn' | 'bad';
  /** The nodes this socket serves. Wires are drawn to them. */
  nodes: string[];
  label?: string;
}

export interface GLane {
  id: string;
  title: string;
  note?: string;
  locked?: boolean;
  dashed?: boolean;
  /** A movable node may be dropped here. */
  accepts?: boolean;
  /** Text of the marker where a path crosses this lane without stopping. */
  way?: string;
  /** Said when a drop is refused: what kind of lane this is. */
  kind?: string;
  label?: string;
}

export interface GraphModel {
  nodes: GNode[];
  sockets: GSocket[];
  /** In drawing order. */
  lanes: GLane[];
  /** The lane the flow forks from. */
  base: string;
  /** The lanes that take extra room when horizontal (the work lane keeps its label under the line). */
  work: string;
  bay: string;
}

export type RefKind = 'node' | 'socket' | 'lane';

export interface NodeRef {
  kind: RefKind;
  id: string;
}

export interface LensLine {
  text: string;
  tone?: 'ok' | 'warn';
}

/** A lens changes the line under each node's title. Parts and plugins add lenses through the `diagram.lens` seam. */
export interface LensItem {
  id: string;
  name: string;
  /** Where the lens comes from, shown as a tooltip. */
  from?: string;
  line(nodeId: string): LensLine | null;
}

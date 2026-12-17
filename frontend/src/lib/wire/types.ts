// The exercise script: everything that makes one exercise, as data. See docs/dev/WIREFRAME.md.

import type { Vec3 } from './math.ts';

/**
 * Values in a pose. Joint angles in degrees, keyed `joint.dof` (both sides) or `jointL.dof` /
 * `jointR.dof`. Also `root.x|y|z` (metres, moves the body after it is supported) and
 * `<prop>.x|y|z` (metres) / `<prop>.pitch|yaw|roll` (degrees), which move a prop from where it is attached.
 */
export type Pose = Record<string, number>;

export type PropKind =
  | 'barbell' | 'dumbbell' | 'bench' | 'pullupBar' | 'station' | 'dHandle' | 'rope' | 'latBar' | 'post' | 'wall';

export interface PropSpec {
  id: string;
  kind: PropKind;
  /**
   * What the prop is fixed to: a bone (`chest` for a bar on the back), `hands` (held in both),
   * `handL` / `handR` (held in one), or `world`.
   */
  on: string;
  /** Offset from the bone's joint in the bone's frame, from the hand, or the position in the world. Metres. */
  at?: Vec3;
  /** Keep the prop level instead of turning with its bone. */
  level?: boolean;
  /** Turn about the vertical, degrees (world props). */
  turn?: number;
  /**
   * Sizes by kind, metres unless noted: bench `incline` (degrees); station `width`, `height`,
   * `pulleyL`, `pulleyR` (pulley heights); pullupBar `height`, `width`; post `height` (anchor);
   * latBar `length`; wall `width`, `height`.
   */
  params?: Record<string, number>;
  /** A held handle or rope turns to face this point, usually the pulley its cable runs to. */
  toward?: string;
}

/** One hand on a prop: at a named point of it, or at `offset` in its frame, elbow toward `pole` (chest frame). */
export interface Grip { prop: string; point?: string; offset?: Vec3; pole?: Vec3 }

/**
 * A cable or band between two points. A point is `<prop>.<point>` or a bone's joint (`shinL` is
 * the knee), either followed by `@x,y,z` for an offset in its frame.
 */
export interface Link { from: string; to: string; kind?: 'cable' | 'band' }

export type Support = 'feet' | 'knees' | 'hands' | 'fixed';

export interface ExerciseScript {
  id: string;
  name: string;
  /** Joint angles every pose starts from. */
  defaults?: Pose;
  /** Named key poses the timeline moves between. */
  poses: Record<string, Pose>;
  /**
   * The movement, one command per step, separated by `|` or new lines:
   * `start <pose>`, `to <pose> <seconds> [linear|ease|in|out]`, `hold <seconds>`.
   */
  timeline: string;
  /**
   * What holds the body up. `feet` (the default with a stance): feet planted on the stance.
   * `knees`: kneeling on the stance's spots. `hands`: hanging from the grips. `fixed`: the pelvis
   * stays at `root` (lying, seated); with a stance the feet still reach their spots.
   */
  support?: Support;
  /**
   * Where the feet (or knees) go: `width` between them in metres, toes turned out in degrees,
   * `z` forward, `stagger` metres with the left foot forward of the right (negative: right forward).
   */
  stance?: { width: number; turnout?: number; z?: number; stagger?: number } | null;
  /** Where the pelvis is for `fixed` support, and where hanging or kneeling starts from. */
  root?: Vec3;
  props?: PropSpec[];
  /** Both hands on one prop: grip width in metres, elbows toward `pole` (chest frame, left side; mirrored for the right). */
  hands?: { grip: string; width: number; pole?: Vec3 };
  /** Each hand on its own prop. Wins over `hands` for that side. */
  grips?: { L?: Grip; R?: Grip };
  links?: Link[];
  /**
   * Keep a point over mid-foot (`com`, a prop, a prop point, or a bone) by moving the listed
   * joints together, each by its gain times the same correction in degrees.
   */
  balance?: { keep: string; adjust: Pose };
  /** A point whose path is drawn as a dashed line: a prop point or a bone (`head`, `handR`). */
  trace?: string;
  camera?: {
    /** Orbit range in degrees: 0 is in front, 90 the figure's left side. */
    yaw?: [number, number];
    /** Degrees above the horizon. */
    pitch?: number;
    /** Seconds for one sweep there and back. */
    period?: number;
  };
  /** The pose (or a time in seconds) shown as the still. */
  still?: string | number;
  /** Other names it goes by, for an exercise of your own that is not in the catalogue. */
  aliases?: string[];
}

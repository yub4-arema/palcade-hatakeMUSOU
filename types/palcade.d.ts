/*! Palcade SDK v2.5.3 */
type PalcadeEventHandler = (data: unknown, from?: string) => void;
interface PalcadeRpc {
	call<Result = unknown>(method: string, params?: unknown): Promise<Result>;
	notify(method: string, params?: unknown, transfer?: Transferable[]): void;
	on(event: string, handler: PalcadeEventHandler): () => void;
	receive(message: unknown): void;
}
export interface InitOptions {
	/** The game shows its own title screen and calls palcade.ready() once it is visible */
	startScreen?: boolean;
}
/**
 * Helpers for smooth multiplayer movement. They only work on values you pass in; they do not talk to Palcade.
 *
 * Interpolation: keep the last few public states with the server time they were made (room.stateAt), and draw the world a
 * little in the past (room.serverNow() - delay), blending the two states around that moment.
 *
 *   const buffer = Palcade.sync.snapshots({ delay: 100 })
 *   room.on('state', (state) => buffer.push(room.stateAt ?? room.serverNow(), state))
 *   room.on('reconnected', () => buffer.clear())
 *   function frame() { const view = buffer.sample(room.serverNow(), lerpWorld); draw(view); requestAnimationFrame(frame) }
 *
 * Prediction: apply your own input at once, and when the server's state arrives, start again from it and replay the inputs it
 * has not processed yet. The server tells which input it processed last (for example state.players[me].seq).
 *
 *   const me = Palcade.sync.prediction({ apply: (player, input) => move(player, input) })
 *   const seq = me.input(input); room.send({ ...input, seq }, { lossy: true })
 *   room.on('state', (state) => me.reconcile(state.players[room.me.id], state.players[room.me.id].seq))
 *   draw(me.state)
 */
/** Blends two values: alpha 0 gives a, 1 gives b. */
export type Lerp<T> = (a: T, b: T, alpha: number) => T;
declare function lerp<T>(a: T, b: T, alpha: number): T;
export interface SnapshotBuffer<T> {
	/**
	 * Adds a state made at server time `at` (room.stateAt). A time at or before the newest is ignored, except one more than
	 * 5 seconds back, which starts the buffer over (a new round or a rejoin). Call clear() on room 'reconnected' too.
	 */
	push(at: number, state: T): void;
	/** The state at serverTime − delay, blended between the two snapshots around it (the newest one when time runs past it). */
	sample(serverTime: number, blend?: Lerp<T>): T | undefined;
	clear(): void;
}
declare function snapshots<T>(options?: {
	delay?: number;
	max?: number;
}): SnapshotBuffer<T>;
export interface Prediction<S, I> {
	/** The predicted state: the last server state with every unconfirmed input applied. */
	readonly state: S | undefined;
	/** Applies an input now and returns its sequence number (send it with the input; the server echoes the last one it applied). */
	input(input: I): number;
	/** Starts again from the server's state, which has applied inputs up to `seq`, and replays the newer ones. Returns the prediction. */
	reconcile(serverState: S, seq: number): S;
}
declare function prediction<S, I>(options: {
	apply: (state: S, input: I) => S;
	initial?: S;
	maxPending?: number;
}): Prediction<S, I>;
/** Gamepad buttons and sticks by their W3C Standard Gamepad (Xbox layout) names. */
export type PadControl = "A" | "B" | "X" | "Y" | "LB" | "RB" | "LT" | "RT" | "Back" | "Start" | "L3" | "R3" | "Up" | "Down" | "Left" | "Right";
export type PadStick = "leftStick" | "rightStick" | "dpad";
export interface ButtonAction {
	type?: "button";
	/** KeyboardEvent.code values, e.g. 'Space', 'KeyZ' */
	keys?: string[];
	pad?: PadControl;
	/** Show an on-screen button on touch screens */
	touch?: boolean;
}
export interface StickAction {
	type: "stick";
	/** 'WASD', 'Arrows', or four codes in the order up, left, down, right */
	keys?: (string | [
		string,
		string,
		string,
		string
	])[];
	pad?: PadStick;
	/** Show an on-screen stick on touch screens */
	touch?: boolean;
}
export type ActionMap = Record<string, ButtonAction | StickAction>;
type Messages = Record<string, Record<string, string>>;
type MessageValues = Record<string, string | number>;
/** A seat the Room gave to a bot. */
export interface BotPlayer {
	id: string;
	name: string;
	color: string;
	kind: "bot";
}
/** Who plays a seat: a person, the user's Pal (an LLM) or a bot (the game's own bot function in server.js). */
export type PlayerKind = "human" | "pal" | "bot";
/** A Pal's bubble body. Palcade draws it in code, not from a file; see the players skill for how to rebuild it. */
export interface PalBody {
	shape: "shabon" | "shabon-cloud" | "shabon-drop" | "shabon-ring" | "shabon-cat" | "dumbo" | "clione" | "jelly" | "ray" | "slug";
	/** Body color (#rrggbb) */
	color: string;
}
/**
 * A player's Palcade avatar (the costume they chose), served from cdn.palcade.ai with CORS open.
 * The model is 1 m tall before scale, stands on the origin and faces +Z. Its body keeps the default blue-green;
 * the white (red channel) of maskUrl marks the body, which Palcade paints in the player's color.
 */
export interface PlayerAvatar {
	/** GLB (glTF binary) */
	url: string;
	/** PNG over the model's UVs: red = body, green = face screen. Absent when the costume is not recolored */
	maskUrl?: string;
	/** Multiply the model by this so every costume has the same body size */
	scale: number;
	/** Pals only. When set, Palcade shows the Pal as this bubble body instead of the costume model */
	bot?: PalBody;
}
export interface RoomPlayer {
	id: string;
	name?: string;
	color?: string;
	kind?: PlayerKind;
	/** For people and Pals. Bots have none, so draw them with the game's own look */
	avatar?: PlayerAvatar;
}
interface LocalizedLabel {
	en: string;
	ja: string;
}
/** The talking groups server.js set with ctx.setVoice({ phase, groups }). Players outside every group hear nothing. */
export interface VoiceGroups {
	phase: LocalizedLabel;
	/** `players` speak and hear inside the group; `listeners` only hear it. */
	groups: {
		id: string;
		label: LocalizedLabel;
		players: string[];
		listeners?: string[];
	}[];
	/** Which groups people watching from the waiting room may hear ('none', 'all' or group ids). */
	spectators: "none" | "all" | string[];
}
export interface RoomInfo {
	id: string;
	me: RoomPlayer;
	players: RoomPlayer[];
	state: unknown;
	/**
	 * This screen only watches (an Astral Reef relay of a round that bots play). `me` is not among `players`, and what it
	 * sends is ignored. Draw the round from `state` as a spectator would, and do not wait for this player's input.
	 */
	spectator?: true;
}
/** Options for room.send / room.sendTo. */
export interface SendOptions {
	/**
	 * May be dropped or arrive out of order (positions, aim, anything the next message replaces). Sent over the unreliable
	 * channel when the game uses LiveKit and the encoded message is at most 1000 bytes; otherwise it is delivered like any message.
	 * server.js receives it in message() like any other.
	 */
	lossy?: boolean;
}
export interface Room extends RoomInfo {
	send(data: unknown, options?: SendOptions): void;
	sendTo(playerId: string, data: unknown, options?: SendOptions): void;
	/**
	 * The server's clock (ms, the same clock as ctx.now in server.js), estimated from the frames this player received.
	 * Use it to place snapshots on one timeline (see Palcade.sync). Before the first server frame it returns Date.now().
	 */
	serverNow(): number;
	/** The server time (ctx.now) of the step that produced room.state, or null when unknown (rooms without server.js). */
	stateAt: number | null;
	on(event: string, handler: PalcadeEventHandler): () => void;
	/** Ends the round for everyone in the room (rooms without server.js; server.js calls ctx.end()). */
	end(): void;
	/** Unsubscribe this World and its listeners; the outer Palcade Room stays joined. */
	leave(): Promise<unknown>;
}
type ScoreOrder = "desc" | "asc";
interface ScoreOptions {
	/** desc: 大きいほど良い（既定）。asc: タイムなど小さいほど良い */
	order?: ScoreOrder;
}
interface Achievement {
	key: string;
	target: number;
	labels: Record<"en" | "ja", string>;
}
interface AchievementProgress {
	achievementKey: string;
	value: number;
	unlockedAt: string | null;
}
declare const RESULT_OUTCOMES: readonly [
	"clear",
	"fail",
	"win",
	"lose",
	"draw",
	"quit"
];
type ResultOutcome = (typeof RESULT_OUTCOMES)[number];
interface TakeResult {
	saved: boolean;
}
/** What the Palcade page tells the game when it connects. */
export interface StartInfo {
	/** The language the player chose in Palcade */
	locale: "ja" | "en" | string;
	player: {
		id: string;
		name?: string;
		color?: string;
	};
	world: {
		id: string;
		revisionId: string;
		title?: string;
		maxPlayers?: number;
	};
	/** True while the owner plays the draft in the editor */
	preview: boolean;
	/** Who started this round from the Room's waiting room; null when the game was opened directly */
	roomStart: null | {
		hostId: string;
		players: {
			id: string;
			name?: string;
			color?: string;
		}[];
	};
}
declare function createClient(view: Window, rpc: PalcadeRpc, info: StartInfo): {
	/** The game has loaded: with startScreen, call it once the title screen is visible */
	ready: () => Promise<void>;
	gameservice: {
		save: {
			get: (key: unknown) => Promise<any>;
			set: (key: unknown, value: unknown) => Promise<unknown>;
			remove: (key: unknown) => Promise<unknown>;
		};
		scores: {
			submit: (value: unknown, options?: ScoreOptions) => Promise<unknown>;
			top: (limit?: number, options?: ScoreOptions) => Promise<unknown>;
		};
		achievements: {
			list: () => Promise<Achievement[]>;
			progress: () => Promise<AchievementProgress[]>;
			report: (key: string, value: number) => Promise<AchievementProgress>;
		};
		start: () => Promise<void>;
		finish: () => Promise<unknown>;
		exit: () => Promise<void>;
		bot: {
			create: () => Promise<BotPlayer>;
			remove: (id: string) => Promise<void>;
		};
	};
	/** The world's id and revision, with its analytics and the loaders for fields and studios */
	world: {
		analytics: {
			logOnboardingFunnelStep(step: number, stepName?: string): void;
			logFunnelStep(funnelName: string, funnelSessionId: string | null | undefined, step: number, stepName?: string): void;
			reportResult(result: {
				outcome: ResultOutcome;
				stage?: number;
				score?: number;
			}): void;
		};
		field: {
			load: () => Promise<Record<string, unknown>>;
		};
		studio: {
			load: () => Promise<Record<string, unknown>>;
		};
		state: {
			load: () => Promise<Record<string, unknown>>;
			on: (_event: "change", handler: (state: Record<string, unknown>) => void) => () => void;
		};
		station: {
			open: (input: {
				serviceId: string;
				objectKey: string;
				position?: [
					number,
					number,
					number
				] | null;
			}) => Promise<{
				opened: boolean;
			}>;
			on: (_event: "closed", handler: (closed: {
				serviceId: string;
				objectKey: string;
			}) => void) => () => void;
		};
		enter: (worldId: string) => Promise<{
			entered: boolean;
		}>;
		id: string;
		revisionId: string;
		title?: string;
		maxPlayers?: number;
	};
	room: {
		join(options?: unknown): Promise<Room>;
		readonly current: Room | null;
		replay: () => Promise<unknown>;
		voice: {
			on(event: "groups", handler: (groups: VoiceGroups) => void): () => void;
		};
	};
	social: {
		invite: () => Promise<void>;
		share: () => Promise<void>;
	};
	input: {
		create: (map: ActionMap) => {
			held: (name: string) => boolean;
			stick: (name: string) => {
				x: number;
				y: number;
			};
			pressed(name: string): boolean;
			label(name: string): string;
			dispose(): void;
		};
	};
	i18n: {
		create: (options: {
			messages: Messages;
			locale?: string;
		}) => Promise<{
			readonly locale: string;
			readonly locales: string[];
			setLocale(value: string): void;
			onChange(listener: (locale: string) => void): () => boolean;
			bindText(element: Node, render: () => string): () => boolean;
			bindAttribute(element: Element, attribute: string, render: () => string): () => boolean;
			t(key: string, values?: MessageValues): string;
		}>;
	};
	camera: {
		take: () => Promise<TakeResult>;
	};
	sync: {
		snapshots: typeof snapshots;
		prediction: typeof prediction;
		lerp: typeof lerp;
	};
	/** The language the player chose in Palcade */
	locale: "ja" | "en" | string;
	player: {
		id: string;
		name?: string;
		color?: string;
	};
	/** True while the owner plays the draft in the editor */
	preview: boolean;
	/** Who started this round from the Room's waiting room; null when the game was opened directly */
	roomStart: null | {
		hostId: string;
		players: {
			id: string;
			name?: string;
			color?: string;
		}[];
	};
};
export type PalcadeClient = ReturnType<typeof createClient>;
/**
 * The SDK on a window: only init and version. Loading the SDK already answers Palcade's camera, the editor's capture and
 * logs (so they work even before init); init() is the handshake that starts the game's services.
 * Tests pass a fake window whose parent records postMessage.
 */
export declare function createPalcade(view?: Window): {
	version: string;
	sync: {
		snapshots: typeof snapshots;
		prediction: typeof prediction;
		lerp: typeof lerp;
	};
	/** Connects to the Palcade page and returns the instance. Calling it again returns the same instance. */
	init(options?: InitOptions): Promise<PalcadeClient>;
};
export type Palcade = ReturnType<typeof createPalcade>;
declare global {
	interface Window {
		Palcade?: Palcade;
	}
}

declare global {
	/** The Palcade SDK loaded with <script src="https://cdn.palcade.ai/sdk/v…/palcade.js"> */
	const Palcade: Palcade;
}

export {};

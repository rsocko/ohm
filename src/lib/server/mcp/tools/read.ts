/**
 * Read tools — auto-execute, return data immediately.
 * These never require user confirmation.
 * All tools respect _homeContext for scoping queries to the active home.
 */

import type { ToolDefinition, ToolResponse } from '../types';
import { getHomeContext } from '../types';
import { db } from '#lib/server/db/index.ts';
import { findBestMatches } from '#lib/server/fuzzy-match.ts';

export const whatIsOnCircuit: ToolDefinition = {
	name: 'what_is_on_circuit',
	description: 'Get everything on a specific circuit: loads, receptacles, total estimated draw, and capacity. Use when user asks "what\'s on circuit 7?" or "what does breaker 3 control?"',
	category: 'read',
	parameters: {
		circuit_number: { type: 'number', description: 'Circuit/breaker number', required: true },
		panel_name: { type: 'string', description: 'Panel name (optional, for multi-panel homes)' }
	},
	async execute(args): Promise<ToolResponse> {
		const home = getHomeContext(args);
		const panelName = args.panel_name as string | undefined;

		// If home context exists and no panel specified, check for ambiguity across panels
		let circuit;
		if (home && !panelName) {
			const panels = await db.getPanels(home.homeId);
			const matches = [];
			for (const panel of panels) {
				const circuits = await db.getCircuits(panel.id);
				const match = circuits.find(c => c.number === Number(args.circuit_number));
				if (match) matches.push({ circuit: match, panelName: panel.name });
			}
			if (matches.length === 0) {
				return { success: false, error: `No circuit #${args.circuit_number} found in ${home.homeName}` };
			}
			if (matches.length > 1) {
				return { success: false, error: `Circuit #${args.circuit_number} exists in multiple panels: ${matches.map(m => m.panelName).join(', ')}. Which panel did you mean?` };
			}
			circuit = matches[0].circuit;
		} else {
			circuit = await db.getCircuitByNumber(Number(args.circuit_number), panelName);
		}

		if (!circuit) {
			return { success: false, error: `No circuit #${args.circuit_number} found${panelName ? ` in ${panelName}` : ''}` };
		}

		const loads = await db.getLoads(circuit.id);
		const receptacles = await db.getReceptacles(circuit.id);
		const totalWatts = loads.reduce((sum, l) => sum + (l.wattage || 0), 0);
		const ratedWatts = circuit.amps * 120; // Assume 120V unless we know otherwise

		return {
			success: true,
			data: {
				circuit: {
					id: circuit.id,
					number: circuit.number,
					amps: circuit.amps,
					description: circuit.description,
					gfciProtected: circuit.gfciProtected,
					panel: circuit.panelName,
					room: circuit.roomName
				},
				loads: loads.map(l => ({
					id: l.id, name: l.name, type: l.deviceType,
					wattage: l.wattage, fixtureCount: l.fixtureCount, room: l.roomName
				})),
				receptacles: receptacles.map(r => ({
					id: r.id, name: r.name, type: r.type,
					direction: r.locDirection, room: r.roomName
				})),
				capacity: {
					ratedAmps: circuit.amps,
					ratedWatts,
					estimatedDrawWatts: totalWatts,
					utilizationPercent: ratedWatts > 0 ? Math.round((totalWatts / ratedWatts) * 100) : null,
					headroomWatts: ratedWatts - totalWatts
				}
			}
		};
	}
};

export const getRoomSummary: ToolDefinition = {
	name: 'get_room_summary',
	description: 'Get all electrical info for a room: which circuits serve it, all loads and receptacles. Use when user asks about a specific room.',
	category: 'read',
	parameters: {
		room_name: { type: 'string', description: 'Room/area name (e.g., "Kitchen", "Master Bedroom")', required: true }
	},
	async execute(args): Promise<ToolResponse> {
		const home = getHomeContext(args);
		const room = await db.getRoomByName(String(args.room_name), home?.homeId);
		if (!room) {
			// Try fuzzy match within the active home
			const rooms = await db.getRooms(home?.homeId);
			const matches = findBestMatches(
				String(args.room_name),
				rooms,
				(r) => r.name,
				{ threshold: 0.25, maxResults: 3 }
			);
			if (matches.length > 0) {
				return { success: false, error: `No exact match for "${args.room_name}"${home ? ` in ${home.homeName}` : ''}. Did you mean: ${matches.map(m => m.label).join(', ')}?` };
			}
			return { success: false, error: `No room found matching "${args.room_name}"${home ? ` in ${home.homeName}` : ''}` };
		}

		const loads = await db.getLoads(undefined, room.id);
		const receptacles = await db.getReceptacles(undefined, room.id);

		// Collect unique circuits serving this room
		const circuitIds = new Set<number>();
		for (const l of loads) if (l.circuitId) circuitIds.add(l.circuitId);
		for (const r of receptacles) if (r.circuitId) circuitIds.add(r.circuitId);

		const circuits = [];
		for (const cId of circuitIds) {
			const c = await db.getCircuit(cId);
			if (c) circuits.push({ id: c.id, number: c.number, amps: c.amps, panel: c.panelName });
		}

		return {
			success: true,
			data: {
				room: { id: room.id, name: room.name, floor: room.floor, home: room.homeName },
				circuits,
				loads: loads.map(l => ({
					id: l.id, name: l.name, type: l.deviceType,
					wattage: l.wattage, fixtureCount: l.fixtureCount, circuit: l.circuitNumber
				})),
				receptacles: receptacles.map(r => ({
					id: r.id, name: r.name, type: r.type,
					direction: r.locDirection, placement: r.locPlacement, circuit: r.circuitNumber
				}))
			}
		};
	}
};

export const getPanelDirectory: ToolDefinition = {
	name: 'get_panel_directory',
	description: 'Get the full breaker schedule for a panel: all circuits with their loads. Use when user asks about a panel or wants a breaker directory.',
	category: 'read',
	parameters: {
		panel_name: { type: 'string', description: 'Panel name (e.g., "Main Panel", "Garage Sub")', required: true }
	},
	async execute(args): Promise<ToolResponse> {
		const home = getHomeContext(args);
		// Scope panel search to active home
		const panels = await db.getPanels(home?.homeId);
		const panel = panels.find(p => p.name.toLowerCase() === String(args.panel_name).toLowerCase());
		if (!panel) {
			return { success: false, error: `No panel "${args.panel_name}" found${home ? ` in ${home.homeName}` : ''}. Available: ${panels.map(p => p.name).join(', ')}` };
		}

		const circuits = await db.getCircuits(panel.id);
		const directory = [];

		for (const c of circuits.sort((a, b) => a.number - b.number)) {
			const loads = await db.getLoads(c.id);
			const receptacles = await db.getReceptacles(c.id);
			directory.push({
				number: c.number,
				amps: c.amps,
				description: c.description,
				gfci: c.gfciProtected,
				room: c.roomName,
				loads: loads.map(l => l.name),
				receptacles: receptacles.map(r => `${r.name} (${r.type || 'outlet'})`),
				totalDevices: loads.length + receptacles.length
			});
		}

		return {
			success: true,
			data: {
				panel: { id: panel.id, name: panel.name, location: panel.location, serviceSize: panel.serviceSize },
				circuits: directory,
				totalCircuits: circuits.length
			}
		};
	}
};

export const findDevice: ToolDefinition = {
	name: 'find_device',
	description: 'Find loads or receptacles by description. Uses fuzzy matching. Use when user asks "where is the..." or "find the..." or describes a device.',
	category: 'read',
	parameters: {
		description: { type: 'string', description: 'What to search for (e.g., "kitchen lights", "garage outlet")', required: true },
		room_name: { type: 'string', description: 'Optional room to narrow search' }
	},
	async execute(args): Promise<ToolResponse> {
		const home = getHomeContext(args);
		const query = String(args.description);
		const roomFilter = args.room_name as string | undefined;

		let roomId: number | undefined;
		if (roomFilter) {
			const room = await db.getRoomByName(roomFilter, home?.homeId);
			roomId = room?.id;
		}

		// If home context but no room filter, get all rooms in this home to filter devices
		let roomIds: number[] | undefined;
		if (home && !roomId) {
			const rooms = await db.getRooms(home.homeId);
			roomIds = rooms.map(r => r.id);
		}

		let loads = await db.getLoads(undefined, roomId);
		let receptacles = await db.getReceptacles(undefined, roomId);

		// Filter to home's rooms if we have home context
		if (roomIds && !roomId) {
			loads = loads.filter(l => l.roomId && roomIds!.includes(l.roomId));
			receptacles = receptacles.filter(r => r.roomId && roomIds!.includes(r.roomId));
		}

		const loadMatches = findBestMatches(query, loads, (l) => l.name, { threshold: 0.2, maxResults: 5 });
		const recMatches = findBestMatches(query, receptacles, (r) => r.name, { threshold: 0.2, maxResults: 5 });

		const results = [
			...loadMatches.map(m => ({
				table: 'Load' as const, id: m.item.id, name: m.label, score: Math.round(m.score * 100),
				type: m.item.deviceType, room: m.item.roomName, circuit: m.item.circuitNumber
			})),
			...recMatches.map(m => ({
				table: 'Receptacle' as const, id: m.item.id, name: m.label, score: Math.round(m.score * 100),
				type: m.item.type, room: m.item.roomName, circuit: m.item.circuitNumber
			}))
		].sort((a, b) => b.score - a.score).slice(0, 8);

		if (results.length === 0) {
			return { success: false, error: `No devices found matching "${query}"${roomFilter ? ` in ${roomFilter}` : ''}` };
		}

		return { success: true, data: { query, results } };
	}
};

export const searchElectrical: ToolDefinition = {
	name: 'search_electrical',
	description: 'Semantic + text search across all tables (homes, rooms, panels, circuits, loads, receptacles). Understands meaning, not just keywords — "things that use a lot of power" finds high-wattage loads, "master bedroom outlets" finds "Primary Bedroom" receptacles.',
	category: 'read',
	parameters: {
		query: { type: 'string', description: 'Search term or natural-language question', required: true }
	},
	async execute(args): Promise<ToolResponse> {
		const query = String(args.query);

		// Try semantic search first (more relevant results)
		try {
			const { semanticSearch } = await import('#lib/server/vector-store.ts');
			const semanticResults = await semanticSearch(query, { limit: 15 });

			if (semanticResults.length > 0) {
				return {
					success: true,
					data: {
						query,
						searchType: 'semantic',
						results: semanticResults.map(r => ({
							type: r.document.type,
							id: r.document.refId,
							label: r.document.label,
							score: Math.round(r.score * 100),
							meta: r.document.meta
						}))
					}
				};
			}
		} catch {
			// Fall through to text search if semantic is unavailable
		}

		// Fallback: plain text search
		const results = await db.searchAll(query);
		if (results.length === 0) {
			return { success: false, error: `No results for "${query}"` };
		}
		return {
			success: true,
			data: {
				query,
				searchType: 'text',
				results: results.slice(0, 20).map(r => ({
					table: r.table, id: r.id, name: r.name,
					fields: r.fields
				}))
			}
		};
	}
};

export const getCircuitCapacity: ToolDefinition = {
	name: 'get_circuit_capacity',
	description: 'Analyze amperage/capacity for a circuit. Shows rated vs estimated draw and headroom. Use when user asks about capacity or "can I add X to circuit Y?"',
	category: 'read',
	parameters: {
		circuit_number: { type: 'number', description: 'Circuit number', required: true },
		panel_name: { type: 'string', description: 'Panel name (optional)' }
	},
	async execute(args): Promise<ToolResponse> {
		const home = getHomeContext(args);
		const panelName = args.panel_name as string | undefined;

		let circuit;
		if (home && !panelName) {
			const panels = await db.getPanels(home.homeId);
			const matches = [];
			for (const panel of panels) {
				const circuits = await db.getCircuits(panel.id);
				const match = circuits.find(c => c.number === Number(args.circuit_number));
				if (match) matches.push({ circuit: match, panelName: panel.name });
			}
			if (matches.length === 0) {
				return { success: false, error: `Circuit #${args.circuit_number} not found in ${home.homeName}` };
			}
			if (matches.length > 1) {
				return { success: false, error: `Circuit #${args.circuit_number} exists in multiple panels: ${matches.map(m => m.panelName).join(', ')}. Which panel?` };
			}
			circuit = matches[0].circuit;
		} else {
			circuit = await db.getCircuitByNumber(Number(args.circuit_number), panelName);
		}

		if (!circuit) {
			return { success: false, error: `Circuit #${args.circuit_number} not found` };
		}

		const loads = await db.getLoads(circuit.id);
		const totalWatts = loads.reduce((sum, l) => sum + (l.wattage || 0), 0);
		const voltage = 120; // Default; could enhance with circuit.voltage
		const ratedWatts = circuit.amps * voltage;
		const continuousLimit = ratedWatts * 0.8; // NEC 80% rule

		return {
			success: true,
			data: {
				circuit: { number: circuit.number, amps: circuit.amps, panel: circuit.panelName },
				analysis: {
					ratedWatts,
					continuousLimitWatts: continuousLimit,
					estimatedDrawWatts: totalWatts,
					utilizationPercent: Math.round((totalWatts / ratedWatts) * 100),
					continuousUtilizationPercent: Math.round((totalWatts / continuousLimit) * 100),
					headroomWatts: ratedWatts - totalWatts,
					continuousHeadroomWatts: continuousLimit - totalWatts,
					safeToAddWatts: continuousLimit - totalWatts
				},
				loads: loads.map(l => ({ name: l.name, wattage: l.wattage || 0, type: l.deviceType }))
			}
		};
	}
};

export const listRooms: ToolDefinition = {
	name: 'list_rooms',
	description: 'List all rooms/areas in the active home, grouped by floor. Use when user asks "what rooms do I have?", "show me my rooms", or "list areas".',
	category: 'read',
	parameters: {
		floor: { type: 'string', description: 'Optional floor to filter by (e.g., "1st Floor", "Basement")' }
	},
	async execute(args): Promise<ToolResponse> {
		const home = getHomeContext(args);
		const rooms = await db.getRooms(home?.homeId);

		if (rooms.length === 0) {
			return { success: false, error: `No rooms found${home ? ` in ${home.homeName}` : ''}. Use create_room to add some.` };
		}

		const floorFilter = args.floor as string | undefined;
		let filtered = rooms;
		if (floorFilter) {
			filtered = rooms.filter(r => r.floor?.toLowerCase() === floorFilter.toLowerCase());
			if (filtered.length === 0) {
				const floors = [...new Set(rooms.map(r => r.floor || 'Unassigned'))];
				return { success: false, error: `No rooms on floor "${floorFilter}". Available floors: ${floors.join(', ')}` };
			}
		}

		// Group by floor
		const byFloor: Record<string, { id: number; name: string; description?: string }[]> = {};
		for (const r of filtered) {
			const floor = r.floor || 'Unassigned';
			if (!byFloor[floor]) byFloor[floor] = [];
			byFloor[floor].push({ id: r.id, name: r.name, description: r.description });
		}

		return {
			success: true,
			data: {
				home: home?.homeName || 'All homes',
				totalRooms: filtered.length,
				byFloor
			}
		};
	}
};

export const getHomeOverview: ToolDefinition = {
	name: 'get_home_overview',
	description: 'Get a high-level summary of the active home: room count, panels, total circuits, device counts. Use when user asks "tell me about my home", "what do I have?", or wants an overview.',
	category: 'read',
	parameters: {},
	async execute(args): Promise<ToolResponse> {
		const home = getHomeContext(args);
		const rooms = await db.getRooms(home?.homeId);
		const panels = await db.getPanels(home?.homeId);

		let totalCircuits = 0;
		let totalLoads = 0;
		let totalReceptacles = 0;

		for (const panel of panels) {
			const circuits = await db.getCircuits(panel.id);
			totalCircuits += circuits.length;
			for (const c of circuits) {
				const loads = await db.getLoads(c.id);
				const recs = await db.getReceptacles(c.id);
				totalLoads += loads.length;
				totalReceptacles += recs.length;
			}
		}

		// Group rooms by floor for summary
		const floors: Record<string, number> = {};
		for (const r of rooms) {
			const floor = r.floor || 'Unassigned';
			floors[floor] = (floors[floor] || 0) + 1;
		}

		return {
			success: true,
			data: {
				home: home?.homeName || 'All homes',
				rooms: { total: rooms.length, byFloor: floors },
				panels: panels.map(p => ({ name: p.name, location: p.location, serviceSize: p.serviceSize })),
				totalCircuits,
				totalLoads,
				totalReceptacles,
				totalDevices: totalLoads + totalReceptacles
			}
		};
	}
};

/** All read tools */
export const readTools: ToolDefinition[] = [
	whatIsOnCircuit,
	getRoomSummary,
	getPanelDirectory,
	findDevice,
	searchElectrical,
	getCircuitCapacity,
	listRooms,
	getHomeOverview
];

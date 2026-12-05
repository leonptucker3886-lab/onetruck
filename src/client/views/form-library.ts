import type { FieldType, FormField } from '../types.ts'

/**
 * Prebuilt form library. These live in code only — "Use this form" copies one
 * into the tenant's own forms (save kind=form) with fresh field ids, where it
 * can be edited like any form the crew built themselves.
 */
export interface LibraryForm {
  key: string
  name: string
  description: string
  trade: string
  fields: Omit<FormField, 'id'>[]
}

const f = (
  label: string,
  type: FieldType,
  options = '',
  required = false,
): Omit<FormField, 'id'> => ({ label, type, options, required })

const CONDITION = 'Good,Fair,Needs attention,Failed / unsafe,Not inspected'
const YES_NO_NA = 'Yes,No,Not applicable'

export const FORM_LIBRARY: LibraryForm[] = [
  {
    key: 'chimney-inspection',
    name: 'Chimney Inspection',
    trade: 'Chimney',
    description: 'Full sweep-and-inspect report: flue, creosote, cap, crown, damper, smoke chamber, liner and clearances, with photos and a recommendation.',
    fields: [
      f('Inspection date', 'date', '', true),
      f('Appliance served', 'select', 'Wood fireplace,Wood stove,Gas fireplace,Oil furnace,Gas furnace,Pellet stove,Other', true),
      f('Flues inspected (count)', 'number', '', true),
      f('Flue condition', 'select', CONDITION, true),
      f('Creosote level', 'select', 'None,Stage 1 — sooty / flaky,Stage 2 — crunchy / tar-like,Stage 3 — glazed / hardened', true),
      f('Creosote thickness (inches, thickest spot)', 'number'),
      f('Swept today?', 'checkbox'),
      f('Chimney cap', 'select', 'Good,Loose,Rusted / damaged,Missing,No cap — recommend one', true),
      f('Crown / wash', 'select', 'Good,Cracked,Spalling / crumbling,No crown,Not inspected', true),
      f('Damper', 'select', 'Opens and seals,Opens — poor seal,Stuck / damaged,Missing,Top-sealing damper fitted', true),
      f('Smoke chamber', 'select', 'Good,Cracked mortar,Rough / unparged,Smoke staining,Not inspected', true),
      f('Liner type', 'select', 'Clay tile,Stainless steel,Cast-in-place,Aluminum,Unlined,Unknown', true),
      f('Liner condition', 'select', 'Good,Cracked tiles,Missing mortar joints,Offset tiles,Corroded,Failed — do not use', true),
      f('Clearances to combustibles', 'select', 'Meets clearance,Too close — noted below,Not checked', true),
      f('Clearance notes (what is too close, and where)', 'textarea'),
      f('Firebox / stove condition', 'select', CONDITION),
      f('Flashing and roofline', 'select', 'Good,Leaking / stained,Rusted,Not inspected'),
      f('CO alarm present and tested?', 'checkbox'),
      f('Photo — flue interior', 'photo', '', true),
      f('Photo — cap and crown', 'photo'),
      f('Photo — firebox / appliance', 'photo'),
      f('Recommendation', 'textarea', '', true),
      f('Urgency', 'select', 'Safe to use,Use with caution,Do not use until repaired,Repair quoted', true),
      f('Customer signature', 'signature', '', true),
    ],
  },
  {
    key: 'hvac-tune-up',
    name: 'HVAC Tune-Up',
    trade: 'HVAC',
    description: 'Seasonal maintenance visit: filter, coils, refrigerant readings, electrical checks and safety switches.',
    fields: [
      f('Service date', 'date', '', true),
      f('System type', 'select', 'Central AC,Heat pump,Gas furnace,Electric furnace,Boiler,Mini-split,Other', true),
      f('Filter size', 'text'),
      f('Filter replaced?', 'checkbox'),
      f('Thermostat checked / calibrated?', 'checkbox'),
      f('Supply air temp (°F)', 'number'),
      f('Return air temp (°F)', 'number'),
      f('Temp split (°F)', 'number'),
      f('Suction pressure (psi)', 'number'),
      f('Head pressure (psi)', 'number'),
      f('Evaporator coil', 'select', CONDITION),
      f('Condenser coil cleaned?', 'checkbox'),
      f('Condensate drain clear?', 'select', YES_NO_NA),
      f('Capacitor reading (µF)', 'number'),
      f('Blower / motor amps', 'number'),
      f('Safety switches tested?', 'checkbox'),
      f('Gas leak check (if gas)', 'select', 'No leak found,Leak found — noted below,Not applicable'),
      f('Photo — data plate / unit', 'photo'),
      f('Findings and recommendation', 'textarea', '', true),
      f('Customer signature', 'signature', '', true),
    ],
  },
  {
    key: 'plumbing-inspection',
    name: 'Plumbing Inspection',
    trade: 'Plumbing',
    description: 'Whole-house plumbing check: pressure, water heater, leaks, drains, shutoffs and fixtures.',
    fields: [
      f('Inspection date', 'date', '', true),
      f('Water pressure (psi)', 'number', '', true),
      f('Main shutoff located and working?', 'select', YES_NO_NA, true),
      f('Water heater type', 'select', 'Tank — gas,Tank — electric,Tankless,Indirect,None / other', true),
      f('Water heater age (years)', 'number'),
      f('Water heater condition', 'select', CONDITION, true),
      f('Expansion tank / T&P valve', 'select', CONDITION),
      f('Visible leaks found?', 'checkbox'),
      f('Leak locations / notes', 'textarea'),
      f('Drains flowing freely?', 'select', 'Yes,Slow drain — noted below,Blocked,Not checked'),
      f('Toilets / fixtures', 'select', CONDITION),
      f('Supply lines / valves', 'select', CONDITION),
      f('Sewer / septic notes', 'textarea'),
      f('Photo — water heater', 'photo'),
      f('Photo — problem area', 'photo'),
      f('Recommendation', 'textarea', '', true),
      f('Customer signature', 'signature', '', true),
    ],
  },
  {
    key: 'roofing-inspection',
    name: 'Roofing Inspection',
    trade: 'Roofing',
    description: 'Roof condition report: covering, flashing, gutters, ventilation and attic signs of leaks.',
    fields: [
      f('Inspection date', 'date', '', true),
      f('Roof covering', 'select', 'Asphalt shingle,Metal,Tile,Flat / membrane,Wood shake,Other', true),
      f('Estimated roof age (years)', 'number'),
      f('Shingles / covering condition', 'select', CONDITION, true),
      f('Missing or damaged shingles (count)', 'number'),
      f('Flashing (chimney, valleys, vents)', 'select', CONDITION, true),
      f('Ridge cap / vents', 'select', CONDITION),
      f('Gutters and downspouts', 'select', 'Good,Clogged,Sagging / detached,Rusted through,No gutters'),
      f('Attic checked for leaks / staining?', 'select', 'Yes — dry,Yes — staining found,No attic access,Not checked', true),
      f('Ventilation', 'select', 'Adequate,Poor — noted below,Not checked'),
      f('Decking / soft spots', 'select', 'Solid,Soft spots — noted below,Not checked'),
      f('Photo — roof overview', 'photo', '', true),
      f('Photo — problem area', 'photo'),
      f('Recommendation', 'textarea', '', true),
      f('Estimate / follow-up wanted?', 'checkbox'),
      f('Customer signature', 'signature', '', true),
    ],
  },
  {
    key: 'general-service-call',
    name: 'General Service Call',
    trade: 'Any trade',
    description: 'Close-out for any job: what was wrong, what was done, parts used and what happens next.',
    fields: [
      f('Date of visit', 'date', '', true),
      f('Reason for call', 'textarea', '', true),
      f('Work performed', 'textarea', '', true),
      f('Parts / materials used', 'textarea'),
      f('Time on site (hours)', 'number'),
      f('Problem resolved?', 'select', 'Yes,Partly — follow-up needed,No — quoted / referred', true),
      f('Follow-up needed', 'textarea'),
      f('Photo — before', 'photo'),
      f('Photo — after', 'photo'),
      f('Notes for the office', 'textarea'),
      f('Customer signature', 'signature', '', true),
    ],
  },
]

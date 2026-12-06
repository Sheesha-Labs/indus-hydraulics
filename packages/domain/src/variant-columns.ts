/**
 * Turning a product's `ProductVariant[]` into a table a buyer can read.
 *
 * `ProductVariant.dimensions` is jsonb, so the rendering side has to answer
 * two questions the database will not: which columns exist for THIS product,
 * and what does the letter `E` mean. Both answers live here, as pure
 * functions, so the storefront, the admin and any exporter agree.
 *
 * ON NOT INVENTING MEANINGS
 *
 * Manufacturer dimension tables print bare letters — A, B, E, F, H — against a
 * drawing, and the drawing is the legend. We have the letters and not the
 * drawing. So the help text says which letter it is and points at the drawing;
 * it does not guess that `B` is "hex face to hose end". The two exceptions are
 * the columns whose source header states its own meaning: `W`, printed as
 * "W- HEX" / "W -NUT", and the tube O.D. column, printed as "Tube O.D.".
 *
 * Guessing here would be the same class of error the Molykote and industrial
 * coupling imports had to undo — a plausible spec value that nobody sourced,
 * copied down a whole category.
 */

export type VariantDimensionKey =
  | RatingDimensionKey
  | 'OD'
  | 'hoseOD'
  | 'burstPressure'
  | 'vacuum'
  | 'bendRadius'
  | 'weightPerMetre'
  | 'tensileKg'
  | 'maxFlowLpm'
  | 'weldPrepOd'
  | 'weldPrepId'
  | 'W'
  | 'Y'
  | 'Y1'
  | 'S1'
  | 'S2'
  | 'S3'
  | 'S4'
  | 'A'
  | 'B'
  | 'C'
  | 'D'
  | 'D1'
  | 'D2'
  | 'D3'
  | 'D4'
  | 'E'
  | 'F'
  | 'H'
  | 'L'
  | 'L1'
  | 'L2'
  | 'L3'
  | 'L4'
  | 'L5'
  | 'L6'
  | 'M1'
  | 'M2'
  | 'M3'
  | 'Q'
  | 'X'
  | 'I'
  | LiftingDimensionKey
  | ValveDimensionKey

/**
 * Keys inside `dimensions` whose value is a string rather than a millimetre
 * figure — an O-ring size is `12.0×2.0`, not a number. They render in their own
 * columns after the numeric ones.
 */
export type VariantTextKey =
  | 'oRing'
  | 'supply'
  | HoseTextKey
  | EquipmentTextKey
  | LiftingTextKey
  | ValveTextKey
  | TubeTextKey
  | SparePartTextKey
  | GaugeTextKey

/**
 * Spare parts, kits and consumables listed against what they fit: `item` says
 * what the part is and `fits` names the model, size or equipment the maker
 * lists it for — "236, 250" on a gate valve part, "Hydril GK 13-5/8 in" on a
 * packing unit, "4-1/2 in drill pipe" on a wiper. Unlike `usedOn` this does
 * not make the table `equipment`.
 */
export type SparePartTextKey = 'fits'

/**
 * Drilling and wellsite pressure gauges: the dial range and unit as printed on
 * the dial face, the dial style, the service trim and the end connection of the
 * gauge sub — the four things a gauge is ordered by.
 */
export type GaugeTextKey = 'range' | 'dial' | 'trim' | 'connection'

/**
 * Heat-transfer tube and pipe: seamless, finned, U-bend and copper-alloy tube.
 *
 * Every column is text, as published. Tube and fin tables print bands and limits
 * as often as single figures: a fin pitch of `6–12`, a wall of `≥2.11`, a plate
 * edge of `≈64 (2 × OD)`, a range-only row of `25.4–219.1`. Parsing those to a
 * number would drop the row or invent a figure. The unit is in each heading, and
 * the inch and BWG columns sit beside the millimetre ones because that is how the
 * trade orders tube. A wall is a minimum or an average wall depending on the
 * standard and the order, so `minWallMm` is a separate column from `wallMm`.
 */
export type TubeTextKey =
  | 'tubeType'
  | 'nps'
  | 'odMm'
  | 'odIn'
  | 'baseTube'
  | 'bwg'
  | 'wallMm'
  | 'wallIn'
  | 'minWallMm'
  | 'minWallIn'
  | 'schedule'
  | 'idMm'
  | 'finType'
  | 'finOdMm'
  | 'finSize'
  | 'finHeightMm'
  | 'finThicknessMm'
  | 'fpi'
  | 'finsPerM'
  | 'finPitchMm'
  | 'segmentWidthMm'
  | 'rootDiaMm'
  | 'wallUnderFinMm'
  | 'grooveHeightMm'
  | 'grooves'
  | 'helixDeg'
  | 'outsideAreaM2m'
  | 'studDiaMm'
  | 'studDiaIn'
  | 'studHeightMm'
  | 'rowSpacingMm'
  | 'rowsPerM'
  | 'coatingMm'
  | 'overallOdMm'
  | 'ctcSrMm'
  | 'btfSrMm'
  | 'ctcLrMm'
  | 'btfLrMm'
  | 'weightLbFt'
  | 'weightUpsetLbFt'
  | 'weightPlainEndLbFt'
  | 'grades'
  | 'coilLength'
  | 'finish'
  | 'tubeMaterial'
  | 'maxLengthM'

/**
 * Lay-flat hose: the catalogue prints the bore with its tolerance (`39 +1.5`)
 * and the wall as a figure or a band (`4.5 ±0.5`, `5.5–6.5`), so both stay text.
 */
export type HoseTextKey = 'insideDia' | 'wall'

/**
 * Ratings and sizes for couplings, pumps, motors and cylinders.
 *
 * These ranges are sold in US units and published that way — a pump's
 * displacement in cm³/rev and in³/rev, a coupling's pressure in psi, a
 * cylinder's bore and stroke in inches — so, as with the lifting loads, the
 * unit is part of the key and nothing is converted. A converted 3,000 psi is
 * 206.84 bar, a figure no catalogue prints and no buyer is looking for.
 */
export type RatingDimensionKey =
  | 'capacityTon'
  | 'capacityLbs'
  | 'boreIn'
  | 'rodIn'
  | 'strokeIn'
  | 'retractedIn'
  | 'extendedIn'
  | 'displacementCc'
  | 'displacementCuIn'
  | 'ratedPsi'
  | 'maxPsi'
  | 'contPsi'
  | 'flowGpm'
  | 'maxFlowGpm'
  | 'ratedRpm'
  | 'maxRpm'
  | 'torqueLbIn'
  | 'columnLoadLbs'
  // gearboxes, winch drives and winches (Dinamic Oil)
  | 'stages'
  | 'outputTorqueNm'
  | 'peakTorqueNm'
  | 'linePullDan'
  | 'ropeSpeed'
  | 'ropeDia'
  | 'ropeCapacityM'
  | 'brakeTorqueNm'
  // metric ratings, as European makers print them (Bosch Rexroth data sheets)
  | 'nominalBar'
  | 'maxBar'
  | 'flowLpm'
  | 'powerKw'
  | 'shaftTorqueNm'
  | 'nominalVolumeL'

/** Text columns for couplings, pumps, motors and cylinders. */
export type EquipmentTextKey =
  | 'item'
  | 'half'
  | 'bodySize'
  | 'mount'
  | 'shaft'
  | 'ports'
  | 'rotation'
  | 'action'
  | 'ratio'
  | 'nominalSize'
  | CartridgeTextKey
  | LubricationTextKey

/**
 * Screw-in hydraulic cartridge valves (Sun Hydraulics).
 *
 * A cartridge is chosen by the cavity it screws into, so the frame size
 * (`series`) and the `cavity` lead the row. Capacity is published as a flow
 * figure in US and metric units side by side ("15 gpm / 60 L/min"), and on a
 * needle valve with the orifice diameter too, so it stays text as printed.
 * Only a cartridge row carries `cavity`, which is what marks the table as
 * `equipment` rather than a fitting table.
 */
export type CartridgeTextKey = 'series' | 'cavity' | 'capacity'

/**
 * Lubrication pumps and lubricators (Bijur Delimon).
 *
 * The maker publishes these as text and in its own units — a reservoir is `4L`, `100 LB` or `1/2GAL`, an output
 * `0.2-1cc/cycle` or `7.5LB/min`, a pressure range in psi and bar side by side — so they stay text and nothing is
 * converted. `systemType`, `lubricant` and `reservoir` are what a lubrication pump row carries and a fitting row
 * never does, so they (and `pressureRatio`, `container`) mark the table as `equipment`.
 *
 * `usedOn` is the spare-parts column: the pump, or pump version, the maker lists the part under. A spares table is
 * equipment too — it has no dimension drawing to offer.
 */
export type LubricationTextKey =
  | 'systemType'
  | 'lubricant'
  | 'reservoir'
  | 'voltage'
  | 'output'
  | 'maxPressure'
  | 'outletThread'
  | 'monitoring'
  | 'pressureRatio'
  | 'container'
  | 'usedOn'

/**
 * Industrial valve tables: gate, globe, check, ball and butterfly.
 *
 * A valve is chosen by size and pressure class before any dimension, so the
 * nominal size as printed (`size`), `dn` and `pressureClass` lead the row. The
 * source tables head their lengths "L (RF)", "L (RTJ)" and "L (BW)" (face to
 * face for flanged ends, end to end for butt-weld ends), so those columns carry
 * that meaning. Everything else on a valve drawing (H, W, D1…) stays a bare
 * letter, for the reason in the module note. A valve's `W` is not a fitting's
 * hex across flats, which is why valves get their own registry rather than
 * borrowing that column.
 */
export type ValveDimensionKey = 'lFf' | 'lRf' | 'lRtj' | 'lBw' | 'weightRfKg' | 'weightBwKg'
/**
 * `model` is the maker's model code where one listing covers several (Model 72
 * GV250, DM 25, PRV 21050). `setRange` is a relief valve's adjustable set-
 * pressure band, never its body rating. `ends` and `service` are the end
 * connections and the trim as the maker words them — a valve's working pressure
 * can depend on both, so they sit beside the class rather than in the copy.
 */
export type ValveTextKey =
  'dn' | 'pressureClass' | 'port' | 'model' | 'setRange' | 'ends' | 'service'

/**
 * Lifting & rigging columns.
 *
 * A rigging catalogue is not a fitting catalogue: the column a buyer selects on
 * is the working load limit, and the loads come in whatever unit the maker
 * rates the part in — tonnes on a G-2130 shackle, pounds on a US eye bolt,
 * kilonewtons on a sling. A rating is never converted: converting 650 lbs to
 * 0.29 t and rounding is exactly how an overstated WLL reaches a customer. So
 * the unit is part of the key (`wllT`, `wllLbs`, `wllKn`) and a table shows the
 * columns its rows carry. Dimensions are the exception — they are converted to
 * millimetres like every other table on the site, because nothing is selected
 * on them.
 *
 * Every named load and geometry column here is headed that way in the source
 * table ("W.L.L.", "Proof test", "Breaking force", "Inside length", "Pin dia.")
 * so its help text repeats the source. Letters stay letters, for the same
 * reason as the fitting columns above.
 */
export type LiftingDimensionKey =
  // loads
  | 'wllT'
  | 'wllKg'
  | 'wllLbs'
  | 'wllKn'
  | 'wllSf4Lbs'
  | 'wllSf5Lbs'
  | 'wllSf5T'
  | 'wllSf6T'
  | 'wllSf4T'
  | 'wllHookLbs'
  | 'wllEyeJawLbs'
  | 'wllKgDoubleFall'
  | 'wllKnSingle'
  | 'wllKnDouble45'
  | 'wllKnDouble90'
  | 'wllKnFour45'
  | 'wllKnFour90'
  | 'proofT'
  | 'proofKg'
  | 'proofLbs'
  | 'proofKn'
  | 'mblT'
  | 'mblKg'
  | 'mblLbs'
  | 'mblKn'
  | 'mblFcKn'
  | 'mblIwrcKn'
  | 'mbl1370Kn'
  | 'mbl1470Kn'
  | 'mbl1570Kn'
  | 'mbl1770FcKn'
  | 'mbl1770IwrcKn'
  | 'mbl1960FcKn'
  | 'mbl1960IwrcKn'
  | 'lcKg'
  | 'lcKn'
  | 'lcDaN'
  | 'pullKn'
  | 'uhpT'
  // hoist performance
  | 'liftHeight'
  | 'liftHeightDoubleFall'
  | 'liftSpeed'
  | 'liftSpeedDoubleFall'
  | 'handEffort'
  | 'loadChainDia'
  | 'chainFalls'
  | 'motorKw'
  | 'minHookDistance'
  | 'minCurveRadius'
  | 'travelSpeedMpm'
  | 'travelMotorKw'
  | 'dutyRatingEd'
  | 'testLoadKn'
  | 'wheelDiaMm'
  | 'phase'
  | 'frequencyHz'
  | 'currentA'
  | 'divisionKg'
  | 'extraWeightPerMetre'
  | 'energyKnm'
  | 'reactionKn'
  | 'torqueNm'
  | 'lengthM'
  | 'minSlingM'
  // buoys and chain
  | 'buoyancyKg'
  | 'volumeL'
  | 'linksPerShot'
  // named geometry
  | 'materialDia'
  | 'wireDia'
  | 'coatedDia'
  | 'pinDia'
  | 'insideLength'
  | 'insideWidth'
  | 'insideWidthSmall'
  | 'insideWidthLarge'
  | 'outsideWidth'
  | 'insideDia'
  | 'overallLength'
  | 'bodyLength'
  | 'threadLength'
  | 'eyeId'
  | 'holeDia'
  | 'afterSwage'
  | 'handleLength'
  | 'takeUp'
  | 'pitch'
  | 'usableLength'
  | 'shankLength'
  | 'headDia'
  | 'headHeight'
  | 'wireClearance'
  | 'ringId'
  | 'heightMm'
  // letters a rigging drawing uses that a fitting drawing does not
  | 'AMax'
  | 'BMin'
  | 'BMax'
  | 'B1'
  | 'B2'
  | 'C1'
  | 'E1'
  | 'FMin'
  | 'FMax'
  | 'F1'
  | 'G'
  | 'H1'
  | 'I'
  | 'J'
  | 'K'
  | 'LT'
  | 'M'
  | 'N'
  | 'O'
  | 'P'
  | 'R'
  | 'S'
  | 'T'
  | 'V'
  | 'X'
  | 'a'
  | 'b'
  | 'd'
  | 'h'
  | 'h1'
  | 'k'
  | 'r'
  // weights, as published
  | 'weightKg'
  | 'weightLbs'
  | 'weightPer100Kg'
  | 'weightPer100Lbs'
  | 'weightPer1000Kg'
  | 'weightPer100m'
  | 'weightFcPer100m'
  | 'weightNfcPer100m'
  | 'weightIwrcPer100m'
  | 'weightPer100FtLbs'
  | 'weightPer220mKg'
  | 'weightPerShotKg'

export type LiftingTextKey =
  | 'size'
  | 'grade'
  | 'type'
  | 'linkType'
  | 'pitchTolerance'
  | 'construction'
  | 'tensileGrade'
  | 'chainSize'
  | 'ropeSize'
  | 'beamFlange'
  | 'jawOpening'
  | 'powerSupply'
  | 'dutyClass'
  | 'maxTap'
  | 'colour'
  | 'length'
  | 'ratchet'
  | 'section'
  | 'loopSize'
  | 'pillar'
  | 'steelCore'
  | 'anchorMass'
  | 'thread'
  | 'wireMm'
  | 'wireIn'
  | 'depth'
  | 'configuration'
  | 'span'

/**
 * Units a column can carry. The empty string is a count (falls of chain) and
 * renders with no unit suffix.
 */
export type VariantUnit =
  | 'mm'
  | 'bar'
  | 'kg/m'
  | 'L/min'
  | 't'
  | 'kg'
  | 'lbs'
  | 'kN'
  | 'N'
  | 'm'
  | 'm/min'
  | 'kW'
  | 'kg/100 m'
  | 'kg/100 pcs'
  | 'lbs/100 pcs'
  | 'kg/1000 pcs'
  | 'kNm'
  | 'Nm'
  | 'daN'
  | 'lbs/100 ft'
  | 'kg/220 m'
  | 'L'
  | 'psi'
  | 'GPM'
  | 'cm³/rev'
  | 'in³/rev'
  | 'rpm'
  | 'in'
  | 'lb-in'
  | 'ton'
  | '%'
  | 'Hz'
  | 'A'
  | ''

/**
 * A column's key inside `ProductVariant.dimensions`. Beyond the named keys, a
 * lifting table can carry two kinds the registry does not list one by one:
 * a qualified load (`mblKn@g1770_fc` — a breaking load split by wire grade and
 * core, see `QUALIFIER_LABELS`) and a drawing letter the registry has not met
 * yet (`A1`, `d2`, `Ø1`, `L′` stored as `Lp`), see `DRAWING_LETTER`.
 */
export type VariantColumnKey = VariantDimensionKey | (string & {})

export type VariantColumn = {
  /** Key inside `ProductVariant.dimensions`. */
  key: VariantColumnKey
  /** Column heading. */
  label: string
  /**
   * A fitting's table is millimetres throughout. A hose's is not — it prints a
   * burst pressure in bar, a vacuum rating in bar and a weight per metre — so
   * the unit travels with the column rather than being assumed by the renderer.
   */
  unit: VariantUnit
  /** Tooltip / caption text. Never a guess — see the module note. */
  help: string
  /** Print with thousands separators (3,000 psi). Lifting tables always do. */
  grouped?: boolean
}

const RATING_HELP =
  'as the manufacturer publishes it. A circuit is limited by its lowest-rated component.'
/**
 * Equipment and coupling ratings, in the order a table should show them:
 * what the unit is (capacity, bore, stroke, displacement), then what it is
 * rated to do (pressure, flow, speed, torque). Declared as a function so the
 * registry below can spread it whatever the declaration order.
 */
function ratingColumns(): VariantColumn[] {
  return [
    {
      key: 'capacityTon',
      label: 'Capacity',
      unit: 'ton',
      help: 'Rated capacity in tons, as the manufacturer publishes it.',
      grouped: true,
    },
    {
      key: 'capacityLbs',
      label: 'Capacity',
      unit: 'lbs',
      help: 'Rated capacity in pounds, as the manufacturer publishes it for small threaded-body cylinders.',
      grouped: true,
    },
    { key: 'boreIn', label: 'Bore', unit: 'in', help: 'Cylinder bore diameter, as published.' },
    { key: 'rodIn', label: 'Rod', unit: 'in', help: 'Piston rod diameter, as published.' },
    { key: 'strokeIn', label: 'Stroke', unit: 'in', help: 'Cylinder stroke, as published.' },
    {
      key: 'retractedIn',
      label: 'Retracted',
      unit: 'in',
      help: 'Length with the rod retracted, as published.',
    },
    {
      key: 'extendedIn',
      label: 'Extended',
      unit: 'in',
      help: 'Length with the rod extended, as published.',
    },
    {
      key: 'displacementCc',
      label: 'Displacement',
      unit: 'cm³/rev',
      help: 'Displacement per revolution, as published.',
    },
    {
      key: 'displacementCuIn',
      label: 'Displacement',
      unit: 'in³/rev',
      help: 'Displacement per revolution, as published.',
    },
    {
      key: 'ratedPsi',
      label: 'Rated pressure',
      unit: 'psi',
      help: `Rated working pressure, ${RATING_HELP}`,
      grouped: true,
    },
    {
      key: 'maxPsi',
      label: 'Max pressure',
      unit: 'psi',
      help: `Maximum (intermittent) pressure, ${RATING_HELP}`,
      grouped: true,
    },
    {
      key: 'contPsi',
      label: 'Continuous pressure',
      unit: 'psi',
      help: `Continuous pressure, ${RATING_HELP}`,
      grouped: true,
    },
    {
      key: 'nominalBar',
      label: 'Nominal pressure',
      unit: 'bar',
      help: `Nominal (continuous) pressure, ${RATING_HELP}`,
      grouped: true,
    },
    {
      key: 'maxBar',
      label: 'Max pressure',
      unit: 'bar',
      help: `Maximum pressure, ${RATING_HELP}`,
      grouped: true,
    },
    {
      key: 'nominalVolumeL',
      label: 'Nominal volume',
      unit: 'L',
      help: 'Nominal volume in litres, as published.',
    },
    {
      key: 'flowGpm',
      label: 'Rated flow',
      unit: 'GPM',
      help: `Rated flow in US gallons per minute, ${RATING_HELP}`,
    },
    {
      key: 'maxFlowGpm',
      label: 'Max flow',
      unit: 'GPM',
      help: `Maximum flow in US gallons per minute, ${RATING_HELP}`,
    },
    {
      key: 'flowLpm',
      label: 'Flow',
      unit: 'L/min',
      help: `Flow in litres per minute: at maximum speed for a pump, the rated or maximum flow for a valve, ${RATING_HELP}`,
      grouped: true,
    },
    {
      key: 'ratedRpm',
      label: 'Rated speed',
      unit: 'rpm',
      help: 'Rated shaft speed, as published.',
      grouped: true,
    },
    {
      key: 'maxRpm',
      label: 'Max speed',
      unit: 'rpm',
      help: 'Maximum shaft speed, as published.',
      grouped: true,
    },
    {
      key: 'torqueLbIn',
      label: 'Max torque',
      unit: 'lb-in',
      help: 'Maximum output torque, as published.',
      grouped: true,
    },
    {
      key: 'shaftTorqueNm',
      label: 'Torque',
      unit: 'Nm',
      help: 'Shaft torque at the pressure difference the page states, as published.',
      grouped: true,
    },
    {
      key: 'powerKw',
      label: 'Max power',
      unit: 'kW',
      help: 'Maximum power, as published.',
    },
    {
      key: 'columnLoadLbs',
      label: 'Column load',
      unit: 'lbs',
      help: 'Rated column (push) load, as published.',
      grouped: true,
    },
    // A gearbox is chosen on output torque and ratio, a winch on line pull and rope. The torque basis differs by
    // range (T2max peak, T2 FEM), so the page states which one the column carries.
    {
      key: 'stages',
      label: 'Stages',
      unit: '',
      help: 'Number of planetary reduction stages, as published.',
    },
    {
      key: 'outputTorqueNm',
      label: 'Output torque',
      unit: 'Nm',
      help: `Rated output torque, ${RATING_HELP} The page states which rating it is.`,
      grouped: true,
    },
    {
      key: 'peakTorqueNm',
      label: 'Peak torque',
      unit: 'Nm',
      help: `Maximum (peak) output torque, ${RATING_HELP}`,
      grouped: true,
    },
    {
      key: 'linePullDan',
      label: 'Line pull, 1st layer',
      unit: 'daN',
      help: `Rope pull on the first drum layer, ${RATING_HELP}`,
      grouped: true,
    },
    {
      key: 'ropeSpeed',
      label: 'Rope speed, 1st layer',
      unit: 'm/min',
      help: 'Rope speed on the first drum layer at the stated oil flow, as published.',
    },
    {
      key: 'ropeDia',
      label: 'Rope dia.',
      unit: 'mm',
      help: 'Wire rope diameter the drum is grooved or sized for, as published.',
    },
    {
      key: 'ropeCapacityM',
      label: 'Rope capacity',
      unit: 'm',
      help: 'Rope the drum holds on its last layer, as published.',
    },
    {
      key: 'brakeTorqueNm',
      label: 'Brake torque',
      unit: 'Nm',
      help: 'Static torque of the negative (spring-applied) brake, as published.',
    },
    {
      key: 'weightKg',
      label: 'Weight',
      unit: 'kg',
      help: 'Weight as the manufacturer publishes it.',
    },
  ]
}

/** Keys only a pump, motor or cylinder row carries — they make a table `equipment`. */
const EQUIPMENT_MARKERS: ReadonlySet<string> = new Set([
  'capacityTon',
  'capacityLbs',
  'boreIn',
  'strokeIn',
  'displacementCc',
  'displacementCuIn',
  'ratedRpm',
  'maxRpm',
  'torqueLbIn',
  'outputTorqueNm',
  'linePullDan',
  // metric-rated pumps, motors, valves and accumulators
  'nominalBar',
  'maxBar',
  'flowLpm',
  'nominalVolumeL',
])

/**
 * Every dimension column we know how to render, in the order a table should
 * present them. A product shows the subset its own rows populate.
 *
 * The numbered runs — S1..S4, D..D4, L..L6 — come from the adapter catalogue,
 * which needs more of them than a hose fitting does: an adapter has two or
 * three ends, so it prints a length and an across-flats for each. They carry
 * no more meaning than the bare letters do, for the same reason.
 */
export const VARIANT_DIMENSION_COLUMNS: readonly VariantColumn[] = [
  {
    key: 'OD',
    label: 'Tube O.D.',
    unit: 'mm',
    help: 'Outside diameter of the tube the port is cut for.',
  },
  /*
    Hose columns. Unlike the lettered fitting dimensions these are not read off
    a drawing — the hose catalogue heads each column with what it is, so the
    help text is the source's own meaning rather than a pointer to a legend.
  */
  {
    key: 'hoseOD',
    label: 'O.D.',
    unit: 'mm',
    help: 'Outside diameter of the hose, which is what a clamp or a ferrule has to close on.',
  },
  {
    key: 'burstPressure',
    label: 'Min burst',
    unit: 'bar',
    help: 'Minimum burst pressure. A test figure, never a working limit — never select on it.',
  },
  {
    key: 'vacuum',
    label: 'Vacuum',
    unit: 'bar',
    help: 'Vacuum the hose is rated to hold on suction duty, as published.',
  },
  {
    key: 'bendRadius',
    label: 'Min bend radius',
    unit: 'mm',
    help: 'Tightest centreline radius the hose may be bent to at full working pressure.',
  },
  {
    key: 'weightPerMetre',
    label: 'Weight',
    unit: 'kg/m',
    help: 'Weight of the hose per metre, as published.',
  },
  {
    key: 'tensileKg',
    label: 'Tensile strength',
    unit: 'kg',
    help: 'Axial tensile strength of the hose, as published — what a lay-flat line can carry hanging in a well or dragged behind a tractor.',
    grouped: true,
  },
  {
    key: 'maxFlowLpm',
    label: 'Max flow',
    unit: 'L/min',
    help: `Maximum flow capacity in litres per minute, ${RATING_HELP}`,
    grouped: true,
  },
  {
    key: 'weldPrepOd',
    label: 'Weld prep O.D.',
    unit: 'mm',
    help: 'Outside diameter of the weld preparation, as the source table heads it.',
  },
  {
    key: 'weldPrepId',
    label: 'Weld prep I.D.',
    unit: 'mm',
    help: 'Inside diameter of the weld preparation, as the source table heads it.',
  },
  {
    key: 'W',
    label: 'W',
    unit: 'mm',
    help: 'Nut / hex across flats — the spanner size.',
  },
  /*
    The US adapter catalogue letters its hex Y, not W, and prints the header as
    "Y HEX" (and "Y1 HEX" for a second hex). The letter is kept so the table
    matches the drawing on the same listing; the meaning comes from the header.
  */
  {
    key: 'Y',
    label: 'Y',
    unit: 'mm',
    help: 'Hex across flats — printed "Y HEX" on the manufacturer drawing.',
  },
  {
    key: 'Y1',
    label: 'Y1',
    unit: 'mm',
    help: 'Second hex across flats — printed "Y1 HEX" on the manufacturer drawing.',
  },
  {
    key: 'S1',
    label: 'S1',
    unit: 'mm',
    help: 'Dimension S1 on the manufacturer dimension drawing.',
  },
  {
    key: 'S2',
    label: 'S2',
    unit: 'mm',
    help: 'Dimension S2 on the manufacturer dimension drawing.',
  },
  {
    key: 'S3',
    label: 'S3',
    unit: 'mm',
    help: 'Dimension S3 on the manufacturer dimension drawing.',
  },
  {
    key: 'S4',
    label: 'S4',
    unit: 'mm',
    help: 'Dimension S4 on the manufacturer dimension drawing.',
  },
  { key: 'A', label: 'A', unit: 'mm', help: 'Dimension A on the manufacturer dimension drawing.' },
  { key: 'B', label: 'B', unit: 'mm', help: 'Dimension B on the manufacturer dimension drawing.' },
  { key: 'C', label: 'C', unit: 'mm', help: 'Dimension C on the manufacturer dimension drawing.' },
  { key: 'D', label: 'D', unit: 'mm', help: 'Dimension D on the manufacturer dimension drawing.' },
  {
    key: 'D1',
    label: 'D1',
    unit: 'mm',
    help: 'Dimension D1 on the manufacturer dimension drawing.',
  },
  {
    key: 'D2',
    label: 'D2',
    unit: 'mm',
    help: 'Dimension D2 on the manufacturer dimension drawing.',
  },
  {
    key: 'D3',
    label: 'D3',
    unit: 'mm',
    help: 'Dimension D3 on the manufacturer dimension drawing.',
  },
  {
    key: 'D4',
    label: 'D4',
    unit: 'mm',
    help: 'Dimension D4 on the manufacturer dimension drawing.',
  },
  { key: 'E', label: 'E', unit: 'mm', help: 'Dimension E on the manufacturer dimension drawing.' },
  { key: 'F', label: 'F', unit: 'mm', help: 'Dimension F on the manufacturer dimension drawing.' },
  { key: 'H', label: 'H', unit: 'mm', help: 'Dimension H on the manufacturer dimension drawing.' },
  { key: 'L', label: 'L', unit: 'mm', help: 'Dimension L on the manufacturer dimension drawing.' },
  {
    key: 'L1',
    label: 'L1',
    unit: 'mm',
    help: 'Dimension L1 on the manufacturer dimension drawing.',
  },
  {
    key: 'L2',
    label: 'L2',
    unit: 'mm',
    help: 'Dimension L2 on the manufacturer dimension drawing.',
  },
  {
    key: 'L3',
    label: 'L3',
    unit: 'mm',
    help: 'Dimension L3 on the manufacturer dimension drawing.',
  },
  {
    key: 'L4',
    label: 'L4',
    unit: 'mm',
    help: 'Dimension L4 on the manufacturer dimension drawing.',
  },
  {
    key: 'L5',
    label: 'L5',
    unit: 'mm',
    help: 'Dimension L5 on the manufacturer dimension drawing.',
  },
  {
    key: 'L6',
    label: 'L6',
    unit: 'mm',
    help: 'Dimension L6 on the manufacturer dimension drawing.',
  },
  {
    key: 'M1',
    label: 'M1',
    unit: 'mm',
    help: 'Dimension M1 on the manufacturer dimension drawing.',
  },
  {
    key: 'M2',
    label: 'M2',
    unit: 'mm',
    help: 'Dimension M2 on the manufacturer dimension drawing.',
  },
  {
    key: 'M3',
    label: 'M3',
    unit: 'mm',
    help: 'Dimension M3 on the manufacturer dimension drawing.',
  },
  { key: 'Q', label: 'Q', unit: 'mm', help: 'Dimension Q on the manufacturer dimension drawing.' },
  { key: 'X', label: 'X', unit: 'mm', help: 'Dimension X on the manufacturer dimension drawing.' },
  { key: 'I', label: 'I', unit: 'mm', help: 'Dimension I on the manufacturer dimension drawing.' },
  ...ratingColumns(),
]

export type VariantTextColumn = {
  key: VariantTextKey
  label: string
  help: string
  /**
   * Leading columns render straight after the part number — a rigging table is
   * read by size first. Trailing ones render after the numeric columns, which
   * is where an O-ring size belongs on a fitting.
   */
  lead?: boolean
}

/**
 * Non-numeric columns. `S1`/`S2` deliberately are NOT here: the master
 * catalogue prints them as bare letters against a drawing, exactly like A/B/C,
 * and calling either one "across flats" would be the guess this module exists
 * to avoid — even though that is what they almost certainly are.
 */
export const VARIANT_TEXT_COLUMNS: readonly VariantTextColumn[] = [
  {
    key: 'oRing',
    label: 'O-ring',
    help: 'O-ring size supplied with the fitting, as inside diameter × section.',
  },
  // Lay-flat hose: inside diameter with tolerance and wall thickness, as printed.
  {
    key: 'insideDia',
    label: 'I.D. (mm)',
    help: 'Inside diameter in millimetres with its tolerance, as published.',
    lead: true,
  },
  {
    key: 'wall',
    label: 'Wall (mm)',
    help: 'Wall thickness in millimetres, as published — a single figure or a band.',
    lead: true,
  },
  // Hose sold by the box, coil, reel or cut length: one row per way it is supplied.
  {
    key: 'supply',
    label: 'Supply',
    help: 'Length and packaging the part number is supplied in, as published.',
    lead: true,
  },
  {
    key: 'item',
    label: 'Description',
    help: 'What this part number is, as the manufacturer lists it.',
    lead: true,
  },
  {
    key: 'half',
    label: 'Type',
    help: 'Which part of the coupling this is: coupler (female half), nipple (male half), complete set, dust cap or adapter.',
    lead: true,
  },
  {
    key: 'bodySize',
    label: 'Body size',
    help: 'Nominal body size of the coupling, which sets which halves mate.',
    lead: true,
  },
  {
    key: 'nominalSize',
    label: 'Size',
    help: 'Nominal size (NG) or frame size, as the manufacturer prints it.',
    lead: true,
  },
  { key: 'mount', label: 'Mount', help: 'Mounting flange or pattern, as published.' },
  { key: 'shaft', label: 'Shaft', help: 'Drive shaft, as published.' },
  { key: 'ports', label: 'Ports', help: 'Port type and size, as published.' },
  {
    key: 'rotation',
    label: 'Rotation',
    help: 'Direction of rotation viewed from the shaft end, as published.',
  },
  { key: 'action', label: 'Action', help: 'Single- or double-acting, as published.' },
  {
    key: 'ratio',
    label: 'Ratio',
    help: 'Reduction ratio, or the range of ratios the model is built in, as published.',
  },
  // Screw-in cartridge valves — see CartridgeTextKey.
  {
    key: 'series',
    label: 'Series',
    help: 'Frame size the cartridge is built in, as the maker numbers it; one series shares one cavity size.',
    lead: true,
  },
  {
    key: 'cavity',
    label: 'Cavity',
    help: 'Cavity the cartridge screws into, as the maker designates it.',
    lead: true,
  },
  {
    key: 'capacity',
    label: 'Capacity',
    help: 'Rated flow capacity as published, in US and metric units.',
  },
  // Lubrication pumps and lubricators — see LubricationTextKey.
  {
    key: 'systemType',
    label: 'System',
    help: 'Lubrication system the pump feeds — SLR (single-line resistance), PDI (positive-displacement injector), progressive, Dualine or multi-line — as published.',
  },
  {
    key: 'lubricant',
    label: 'Lubricant',
    help: 'Oil or grease, with the viscosity or NLGI range the pump handles, as published.',
  },
  {
    key: 'reservoir',
    label: 'Reservoir',
    help: 'Reservoir capacity in the unit the maker publishes it.',
  },
  {
    key: 'pressureRatio',
    label: 'Pressure ratio',
    help: 'Air-motor to fluid pressure ratio of an air-operated pump, as published.',
  },
  {
    key: 'container',
    label: 'Fits',
    help: 'Container or drum the pump is built to fit, as published.',
  },
  {
    key: 'voltage',
    label: 'Supply',
    help: 'Motor or control voltage, phase and frequency, as published.',
  },
  {
    key: 'output',
    label: 'Output',
    help: 'Lubricant output per cycle or per minute, as published.',
  },
  {
    key: 'maxPressure',
    label: 'Max pressure',
    help: 'Maximum pressure as the maker publishes it, in psi and bar.',
  },
  { key: 'outletThread', label: 'Outlet', help: 'Outlet port thread, as published.' },
  {
    key: 'monitoring',
    label: 'Monitoring',
    help: 'Level switch, pressure switch, gauge or controller the part number includes, as published.',
  },
  {
    key: 'usedOn',
    label: 'For',
    help: 'Pump, or pump version, the maker lists the spare part under.',
  },
  // Valve spare parts and repair kits — see SparePartTextKey.
  {
    key: 'fits',
    label: 'Fits',
    help: 'Model, size or equipment the maker lists the part or kit for.',
    lead: true,
  },
  // Drilling pressure gauges — see GaugeTextKey.
  {
    key: 'range',
    label: 'Range',
    help: 'Dial range and unit, as printed on the dial face.',
    lead: true,
  },
  {
    key: 'dial',
    label: 'Dial face',
    help: 'Dial face style — standard, luminous, or dual units — as published.',
    lead: true,
  },
  {
    key: 'trim',
    label: 'Service',
    help: 'Service trim — standard, sour gas (H2S), salt water — as published.',
    lead: true,
  },
  { key: 'connection', label: 'End connection', help: 'End connection, as published.', lead: true },
]

/**
 * Text keys only a lubrication pump, pump-spares or cartridge-valve row carries — like EQUIPMENT_MARKERS, they
 * make a table `equipment`.
 */
const EQUIPMENT_TEXT_MARKERS: ReadonlySet<string> = new Set([
  'systemType',
  'lubricant',
  'reservoir',
  'pressureRatio',
  'container',
  'usedOn',
  'cavity',
])

const letter = (key: VariantColumnKey, label: string): VariantColumn => ({
  key,
  label,
  unit: 'mm',
  help: `Dimension ${label} on the manufacturer dimension drawing.`,
})
const WLL_HELP =
  'Working load limit — the most the part may carry in service, as the manufacturer rates it.'
const PROOF_HELP =
  'Proof or test load the manufacturer applies to the part. A test figure — never a working limit.'
const MBL_HELP = 'Minimum breaking load. A test figure — never lift to it.'
const LC_HELP =
  'Lashing capacity — the most a tie-down may hold in service when securing a load (EN 12195). A load-securing figure, not a lifting rating.'
const WEIGHT_HELP = 'Weight as the manufacturer publishes it.'

/**
 * Lifting load columns, in the order a rigging table should show them: working
 * load first, then the test figures. Tables show only the ones their rows carry.
 */
export const LIFTING_LOAD_COLUMNS: readonly VariantColumn[] = [
  { key: 'wllT', label: 'WLL', unit: 't', help: WLL_HELP },
  { key: 'wllKg', label: 'WLL', unit: 'kg', help: WLL_HELP },
  { key: 'wllLbs', label: 'WLL', unit: 'lbs', help: WLL_HELP },
  { key: 'wllKn', label: 'WLL', unit: 'kN', help: WLL_HELP },
  {
    key: 'wllSf4Lbs',
    label: 'WLL 4:1',
    unit: 'lbs',
    help: 'Working load limit at a 4:1 design factor, as published.',
  },
  {
    key: 'wllSf5Lbs',
    label: 'WLL 5:1',
    unit: 'lbs',
    help: 'Working load limit at a 5:1 design factor, as published.',
  },
  {
    key: 'wllSf5T',
    label: 'WLL 5:1',
    unit: 't',
    help: 'Working load limit at a 5:1 design factor, as published.',
  },
  {
    key: 'wllSf6T',
    label: 'WLL 6:1',
    unit: 't',
    help: 'Working load limit at a 6:1 design factor, as published.',
  },
  {
    key: 'wllSf4T',
    label: 'WLL 4:1',
    unit: 't',
    help: 'Working load limit at a 4:1 design factor, as published.',
  },
  {
    key: 'wllHookLbs',
    label: 'WLL, hook ends',
    unit: 'lbs',
    help: 'Working load limit with hook end fittings, which rate lower than eyes or jaws.',
  },
  {
    key: 'wllEyeJawLbs',
    label: 'WLL, eye / jaw ends',
    unit: 'lbs',
    help: 'Working load limit with eye, jaw or stub end fittings.',
  },
  {
    key: 'wllKgDoubleFall',
    label: 'WLL, 2 falls',
    unit: 'kg',
    help: 'Rated load with the hook reeved in two falls through the pulley block.',
  },
  {
    key: 'wllKnSingle',
    label: 'WLL single leg',
    unit: 'kN',
    help: 'Working load of one leg hanging vertically.',
  },
  {
    key: 'wllKnDouble45',
    label: 'WLL 2-leg ≤45°',
    unit: 'kN',
    help: 'Working load of a two-leg sling with each leg up to 45° from vertical.',
  },
  {
    key: 'wllKnDouble90',
    label: 'WLL 2-leg 45–90°',
    unit: 'kN',
    help: 'Working load of a two-leg sling with each leg 45° to 90° from vertical.',
  },
  {
    key: 'wllKnFour45',
    label: 'WLL 4-leg ≤45°',
    unit: 'kN',
    help: 'Working load of a four-leg sling with each leg up to 45° from vertical.',
  },
  {
    key: 'wllKnFour90',
    label: 'WLL 4-leg 45–90°',
    unit: 'kN',
    help: 'Working load of a four-leg sling with each leg 45° to 90° from vertical.',
  },
  { key: 'proofT', label: 'Proof load', unit: 't', help: PROOF_HELP },
  { key: 'proofKg', label: 'Proof load', unit: 'kg', help: PROOF_HELP },
  { key: 'proofLbs', label: 'Proof load', unit: 'lbs', help: PROOF_HELP },
  { key: 'proofKn', label: 'Proof load', unit: 'kN', help: PROOF_HELP },
  { key: 'mblT', label: 'Min breaking load', unit: 't', help: MBL_HELP },
  { key: 'mblKg', label: 'Min breaking load', unit: 'kg', help: MBL_HELP },
  { key: 'mblLbs', label: 'Min breaking load', unit: 'lbs', help: MBL_HELP },
  { key: 'mblKn', label: 'Min breaking load', unit: 'kN', help: MBL_HELP },
  {
    key: 'mblFcKn',
    label: 'MBL, fibre core',
    unit: 'kN',
    help: 'Minimum breaking load of the rope with a fibre core.',
  },
  {
    key: 'mblIwrcKn',
    label: 'MBL, steel core',
    unit: 'kN',
    help: 'Minimum breaking load of the rope with a steel (IWRC) core.',
  },
  {
    key: 'mbl1370Kn',
    label: 'MBL 1370',
    unit: 'kN',
    help: 'Minimum breaking load at 1370 N/mm² wire grade.',
  },
  {
    key: 'mbl1470Kn',
    label: 'MBL 1470',
    unit: 'kN',
    help: 'Minimum breaking load at 1470 N/mm² wire grade.',
  },
  {
    key: 'mbl1570Kn',
    label: 'MBL 1570',
    unit: 'kN',
    help: 'Minimum breaking load at 1570 N/mm² wire grade.',
  },
  {
    key: 'mbl1770FcKn',
    label: 'MBL 1770 FC',
    unit: 'kN',
    help: 'Minimum breaking load, 1770 N/mm² rope grade, fibre core.',
  },
  {
    key: 'mbl1770IwrcKn',
    label: 'MBL 1770 IWRC',
    unit: 'kN',
    help: 'Minimum breaking load, 1770 N/mm² rope grade, steel core.',
  },
  {
    key: 'mbl1960FcKn',
    label: 'MBL 1960 FC',
    unit: 'kN',
    help: 'Minimum breaking load, 1960 N/mm² rope grade, fibre core.',
  },
  {
    key: 'mbl1960IwrcKn',
    label: 'MBL 1960 IWRC',
    unit: 'kN',
    help: 'Minimum breaking load, 1960 N/mm² rope grade, steel core.',
  },
  { key: 'lcKg', label: 'LC', unit: 'kg', help: LC_HELP },
  { key: 'lcKn', label: 'LC', unit: 'kN', help: LC_HELP },
  { key: 'lcDaN', label: 'LC', unit: 'daN', help: LC_HELP },
  {
    key: 'pullKn',
    label: 'Pull load',
    unit: 'kN',
    help: 'Pull the stopper or fitting is rated to hold, as the manufacturer publishes it. Split by the chain grade it is made for.',
    grouped: true,
  },
  {
    key: 'uhpT',
    label: 'Holding capacity',
    unit: 't',
    help: 'Ultimate holding capacity the maker gives for the stated seabed. Actual holding depends on the soil, the fluke angle and how the anchor is set.',
    grouped: true,
  },
]

/** Hoist and trolley performance, headed in the source by what each one is. */
export const LIFTING_PERFORMANCE_COLUMNS: readonly VariantColumn[] = [
  {
    key: 'liftHeight',
    label: 'Standard lift',
    unit: 'm',
    help: 'Lift supplied as standard; longer lifts to order.',
  },
  {
    key: 'liftHeightDoubleFall',
    label: 'Standard lift, 2 falls',
    unit: 'm',
    help: 'Lift supplied as standard when reeved in two falls.',
  },
  {
    key: 'liftSpeed',
    label: 'Lift speed',
    unit: 'm/min',
    help: 'Lifting speed at rated load, as published.',
  },
  {
    key: 'liftSpeedDoubleFall',
    label: 'Lift speed, 2 falls',
    unit: 'm/min',
    help: 'Lifting speed when reeved in two falls.',
  },
  {
    key: 'handEffort',
    label: 'Hand pull',
    unit: 'N',
    help: 'Pull on the hand chain needed to lift the rated load.',
  },
  { key: 'loadChainDia', label: 'Load chain', unit: 'mm', help: 'Diameter of the load chain.' },
  { key: 'chainFalls', label: 'Falls', unit: '', help: 'Number of falls of load chain.' },
  { key: 'motorKw', label: 'Motor', unit: 'kW', help: 'Hoist motor power.' },
  {
    key: 'minHookDistance',
    label: 'Min. hook distance',
    unit: 'mm',
    help: 'Headroom — the closest the two hooks come.',
  },
  {
    key: 'minCurveRadius',
    label: 'Min. curve radius',
    unit: 'm',
    help: 'Tightest beam curve the trolley runs round.',
  },
  {
    key: 'travelSpeedMpm',
    label: 'Travel speed',
    unit: 'm/min',
    help: 'Travel speed of the motorised trolley, end carriage or crane, as published.',
  },
  {
    key: 'travelMotorKw',
    label: 'Travel motor',
    unit: 'kW',
    help: 'Power of the travel (traverse) motor, separate from the hoist motor.',
  },
  {
    key: 'dutyRatingEd',
    label: 'Duty (ED)',
    unit: '%',
    help: 'Intermittent duty rating: the share of each cycle the motor may run at rated load.',
  },
  {
    key: 'testLoadKn',
    label: 'Test load',
    unit: 'kN',
    help: 'Static test load applied at manufacture. A test figure, never a working limit.',
  },
  { key: 'wheelDiaMm', label: 'Wheel', unit: 'mm', help: 'Running wheel diameter.' },
  { key: 'phase', label: 'Phase', unit: '', help: 'Supply phases: 1 or 3.' },
  { key: 'frequencyHz', label: 'Frequency', unit: 'Hz', help: 'Supply frequency.' },
  { key: 'currentA', label: 'Rated current', unit: 'A', help: 'Rated current, as published.' },
  {
    key: 'divisionKg',
    label: 'Division',
    unit: 'kg',
    help: 'Smallest weight step the scale displays.',
  },
  {
    key: 'extraWeightPerMetre',
    label: 'Extra lift weight',
    unit: 'kg/m',
    help: 'Weight added by each extra metre of lift.',
  },
  { key: 'lengthM', label: 'Length', unit: 'm', help: 'Effective working length, as published.' },
  // Spreader beams: the shortest top sling leg that keeps the sling angle inside the chart's limit at that span.
  {
    key: 'minSlingM',
    label: 'Min. top sling',
    unit: 'm',
    help: 'Shortest top sling leg that keeps the sling angle within the stated limit at this span, as the load chart gives it.',
  },
  {
    key: 'energyKnm',
    label: 'Energy absorption',
    unit: 'kNm',
    help: 'Energy the fender absorbs at its rated deflection, as published.',
  },
  {
    key: 'reactionKn',
    label: 'Reaction force',
    unit: 'kN',
    help: 'Force the fender returns at its rated deflection, as published.',
  },
  {
    key: 'torqueNm',
    label: 'Tightening torque',
    unit: 'Nm',
    help: 'Torque to tighten the bolt to, as the manufacturer states it.',
  },
  {
    key: 'buoyancyKg',
    label: 'Net buoyancy',
    unit: 'kg',
    help: 'Net buoyancy — the weight in water the buoy can carry — as published. A depth-rated buoy loses buoyancy as its rating rises.',
    grouped: true,
  },
  {
    key: 'volumeL',
    label: 'Volume',
    unit: 'L',
    help: 'Displaced volume of the buoy, as published.',
    grouped: true,
  },
  {
    key: 'linksPerShot',
    label: 'Links per shot',
    unit: '',
    help: 'Number of links in one 27.5 m (15 fathom) shot of chain cable, as published.',
  },
]

/** Geometry the source heads by name rather than by letter. */
export const LIFTING_GEOMETRY_COLUMNS: readonly VariantColumn[] = [
  {
    key: 'materialDia',
    label: 'Material dia.',
    unit: 'mm',
    help: 'Diameter of the link or bar stock.',
  },
  { key: 'wireDia', label: 'Wire dia.', unit: 'mm', help: 'Diameter of the individual wire.' },
  {
    key: 'coatedDia',
    label: 'Coated dia.',
    unit: 'mm',
    help: 'Outside diameter over the plastic jacket. The size column is the steel rope inside it.',
  },
  { key: 'pinDia', label: 'Pin dia.', unit: 'mm', help: 'Diameter of the pin or bolt.' },
  {
    key: 'insideLength',
    label: 'Inside length',
    unit: 'mm',
    help: 'Inside length of the link or bow.',
  },
  {
    key: 'insideWidth',
    label: 'Inside width',
    unit: 'mm',
    help: 'Inside width of the link or jaw.',
  },
  {
    key: 'insideWidthSmall',
    label: 'Inside width, small end',
    unit: 'mm',
    help: 'Inside width at the small end of the link.',
  },
  {
    key: 'insideWidthLarge',
    label: 'Inside width, large end',
    unit: 'mm',
    help: 'Inside width at the large end of the link.',
  },
  { key: 'outsideWidth', label: 'Outside width', unit: 'mm', help: 'Outside width of the link.' },
  { key: 'insideDia', label: 'Inside dia.', unit: 'mm', help: 'Inside diameter of the ring.' },
  { key: 'overallLength', label: 'Overall length', unit: 'mm', help: 'Overall length.' },
  {
    key: 'bodyLength',
    label: 'Body length',
    unit: 'mm',
    help: 'Length of the body between the threaded ends.',
  },
  {
    key: 'threadLength',
    label: 'Thread length',
    unit: 'mm',
    help: 'Length of the threaded shank.',
  },
  { key: 'eyeId', label: 'Eye I.D.', unit: 'mm', help: 'Inside diameter of the eye.' },
  { key: 'holeDia', label: 'Hole dia.', unit: 'mm', help: 'Diameter of the fixing hole.' },
  {
    key: 'afterSwage',
    label: 'Max. after swage',
    unit: 'mm',
    help: 'Largest dimension across the sleeve once swaged.',
  },
  {
    key: 'handleLength',
    label: 'Handle length',
    unit: 'mm',
    help: 'Length of the operating handle.',
  },
  { key: 'takeUp', label: 'Take-up', unit: 'mm', help: 'Adjustment the binder takes up.' },
  {
    key: 'pitch',
    label: 'Pitch',
    unit: 'mm',
    help: 'Thread pitch or link pitch, as the source heads it.',
  },
  {
    key: 'usableLength',
    label: 'Usable length',
    unit: 'mm',
    help: 'Length of pin available to pass through the parts.',
  },
  { key: 'shankLength', label: 'Shank length', unit: 'mm', help: 'Length of the pin shank.' },
  { key: 'headDia', label: 'Head dia.', unit: 'mm', help: 'Diameter of the pin head.' },
  { key: 'headHeight', label: 'Head height', unit: 'mm', help: 'Height of the pin head.' },
  {
    key: 'wireClearance',
    label: 'Wire clearance',
    unit: 'mm',
    help: 'Clearance inside the locking wire or loop.',
  },
  { key: 'ringId', label: 'Ring I.D.', unit: 'mm', help: 'Inside diameter of the ring.' },
  {
    key: 'heightMm',
    label: 'Height',
    unit: 'mm',
    help: 'Overall height, as published.',
    grouped: true,
  },
]

/**
 * Letters, in the order a rigging table prints them. The shared letters reuse
 * the fitting columns' definitions so a letter means the same thing everywhere.
 */
export const LIFTING_LETTER_COLUMNS: readonly VariantColumn[] = [
  letter('A', 'A'),
  letter('AMax', 'A max'),
  letter('B', 'B'),
  letter('BMin', 'B min'),
  letter('BMax', 'B max'),
  letter('B1', 'B1'),
  letter('B2', 'B2'),
  letter('C', 'C'),
  letter('C1', 'C1'),
  letter('D', 'D'),
  letter('D1', 'D1'),
  letter('E', 'E'),
  letter('E1', 'E1'),
  letter('F', 'F'),
  letter('FMin', 'F min'),
  letter('FMax', 'F max'),
  letter('F1', 'F1'),
  letter('G', 'G'),
  letter('H', 'H'),
  letter('H1', 'H1'),
  letter('h', 'h'),
  letter('h1', 'h1'),
  letter('I', 'I'),
  letter('J', 'J'),
  letter('K', 'K'),
  letter('k', 'k'),
  letter('L', 'L'),
  letter('L1', 'L1'),
  letter('L2', 'L2'),
  letter('LT', 'LT'),
  letter('M', 'M'),
  letter('N', 'N'),
  letter('O', 'O'),
  letter('P', 'P'),
  letter('R', 'R'),
  letter('r', 'r'),
  letter('S', 'S'),
  letter('T', 'T'),
  letter('V', 'V'),
  letter('W', 'W'),
  letter('X', 'X'),
  letter('a', 'a'),
  letter('b', 'b'),
  letter('d', 'd'),
]

export const LIFTING_WEIGHT_COLUMNS: readonly VariantColumn[] = [
  { key: 'weightKg', label: 'Weight', unit: 'kg', help: WEIGHT_HELP },
  { key: 'weightLbs', label: 'Weight', unit: 'lbs', help: WEIGHT_HELP },
  {
    key: 'weightPer100Kg',
    label: 'Weight',
    unit: 'kg/100 pcs',
    help: 'Weight of 100 pieces, as published.',
  },
  {
    key: 'weightPer100Lbs',
    label: 'Weight',
    unit: 'lbs/100 pcs',
    help: 'Weight of 100 pieces, as published.',
  },
  {
    key: 'weightPer1000Kg',
    label: 'Weight',
    unit: 'kg/1000 pcs',
    help: 'Weight of 1,000 pieces, as published.',
  },
  { key: 'weightPerMetre', label: 'Weight', unit: 'kg/m', help: 'Weight per metre, as published.' },
  {
    key: 'weightPer100m',
    label: 'Weight',
    unit: 'kg/100 m',
    help: 'Weight per 100 metres, as published.',
  },
  {
    key: 'weightFcPer100m',
    label: 'Weight, fibre core',
    unit: 'kg/100 m',
    help: 'Weight per 100 m with a fibre core.',
  },
  {
    key: 'weightNfcPer100m',
    label: 'Weight, natural fibre core',
    unit: 'kg/100 m',
    help: 'Weight per 100 m with a natural fibre core.',
  },
  {
    key: 'weightIwrcPer100m',
    label: 'Weight, steel core',
    unit: 'kg/100 m',
    help: 'Weight per 100 m with a steel (IWRC) core.',
  },
  {
    key: 'weightPer100FtLbs',
    label: 'Weight',
    unit: 'lbs/100 ft',
    help: 'Weight per 100 feet, as published.',
  },
  {
    key: 'weightPer220mKg',
    label: 'Weight',
    unit: 'kg/220 m',
    help: 'Weight of a 220 m coil, as published.',
  },
  {
    key: 'weightPerShotKg',
    label: 'Weight per shot',
    unit: 'kg',
    help: 'Approximate weight of one 27.5 m (15 fathom) shot of chain cable, as published.',
    grouped: true,
  },
]

/** Every lifting numeric column, in table order. */
export const LIFTING_DIMENSION_COLUMNS: readonly VariantColumn[] = [
  ...LIFTING_LOAD_COLUMNS,
  ...LIFTING_PERFORMANCE_COLUMNS,
  ...LIFTING_GEOMETRY_COLUMNS,
  ...LIFTING_LETTER_COLUMNS,
  ...LIFTING_WEIGHT_COLUMNS,
]

export const LIFTING_TEXT_COLUMNS: readonly VariantTextColumn[] = [
  { key: 'size', label: 'Size', help: 'Nominal size as the manufacturer states it.', lead: true },
  // Below-the-hook beams and frames: one row per rigged configuration and span, as the load chart prints it.
  {
    key: 'configuration',
    label: 'Configuration',
    help: 'How the beam is assembled and rigged for this row, as the load chart names it.',
    lead: true,
  },
  {
    key: 'span',
    label: 'Span',
    help: 'Distance between the lifting points the load hangs from, as the load chart prints it.',
    lead: true,
  },
  {
    key: 'grade',
    label: 'Grade',
    help: 'Material grade of this row — carbon and alloy versions share a frame but not a rating.',
    lead: true,
  },
  { key: 'type', label: 'Type', help: 'Manufacturer type within the size.', lead: true },
  {
    key: 'linkType',
    label: 'Link',
    help: 'DIN 5685 form: A is short link, C is long link.',
    lead: true,
  },
  {
    key: 'pitchTolerance',
    label: 'Pitch tolerance',
    help: 'Tolerance on the inside link length (pitch).',
    lead: true,
  },
  { key: 'construction', label: 'Construction', help: 'Strand construction.', lead: true },
  {
    key: 'tensileGrade',
    label: 'Wire grade',
    help: 'Nominal tensile strength of the wire.',
    lead: true,
  },
  { key: 'chainSize', label: 'Chain size', help: 'Chain the fitting is made for.', lead: true },
  {
    key: 'ropeSize',
    label: 'Rope size',
    help: 'Rope diameter the sheave is made for.',
    lead: true,
  },
  { key: 'beamFlange', label: 'Beam flange', help: 'Beam flange width the trolley or clamp fits.' },
  { key: 'jawOpening', label: 'Jaw opening', help: 'Plate thickness range the clamp grips.' },
  { key: 'powerSupply', label: 'Supply', help: 'Electrical supply.' },
  { key: 'dutyClass', label: 'Duty class', help: 'Mechanism duty classification as published.' },
  { key: 'maxTap', label: 'Max. tap', help: 'Largest tap size the eye nut can be re-tapped to.' },
  {
    key: 'colour',
    label: 'Colour',
    help: 'Sling colour. Under EN 1492 the colour marks the rated capacity; check the label on the sling.',
    lead: true,
  },
  { key: 'length', label: 'Length', help: 'Length as published.' },
  {
    key: 'ratchet',
    label: 'Ratchet / fitting',
    help: 'Ratchet handle and end fitting, as published.',
  },
  { key: 'section', label: 'Section', help: 'Cross-section of the link, as published.' },
  { key: 'loopSize', label: 'Eye size', help: 'Size of the sling eye, as published.' },
  {
    key: 'pillar',
    label: 'Pillar',
    help: 'Pillar tube outside diameter × wall thickness, as published.',
  },
  { key: 'steelCore', label: 'Steel core', help: 'Diameter of the steel core, as published.' },
  {
    key: 'wireMm',
    label: 'Wire rope',
    help: 'Wire rope diameter range the socket is made for, in millimetres.',
    lead: true,
  },
  {
    key: 'wireIn',
    label: 'Wire rope (in)',
    help: 'The same wire rope range in inches, as published.',
  },
  {
    key: 'depth',
    label: 'Depth rating',
    help: 'Water depth the buoy is rated to; buoyancy is given at that depth.',
  },
  {
    key: 'anchorMass',
    label: 'For anchor',
    help: 'Anchor mass the fitting is sized for, as published.',
  },
  { key: 'thread', label: 'Thread', help: 'Thread of the swivel nut, as published.' },
]

/** Tube and pipe rows, in reading order. See `TubeTextKey`. */
export const TUBE_TEXT_COLUMNS: readonly VariantTextColumn[] = [
  {
    key: 'tubeType',
    label: 'Type',
    help: 'Product or standard type of this row, where one listing covers several.',
    lead: true,
  },
  {
    key: 'nps',
    label: 'NPS',
    help: 'Nominal pipe size, as the standard publishes it.',
    lead: true,
  },
  {
    key: 'odMm',
    label: 'O.D. (mm)',
    help: 'Outside diameter of the tube or pipe in millimetres.',
    lead: true,
  },
  {
    key: 'odIn',
    label: 'O.D. (in)',
    help: 'The same outside diameter in inches, as the trade orders it.',
    lead: true,
  },
  {
    key: 'baseTube',
    label: 'Base tube (mm)',
    help: 'Oval base tube, major × minor axis in millimetres.',
    lead: true,
  },
  {
    key: 'bwg',
    label: 'BWG',
    help: 'Birmingham Wire Gauge of the wall, the usual way heat-exchanger tube wall is ordered.',
    lead: true,
  },
  {
    key: 'schedule',
    label: 'Schedule',
    help: 'Pipe schedule or weight class (STD, XS, XXS), as the standard publishes it.',
    lead: true,
  },
  {
    key: 'wallMm',
    label: 'Wall (mm)',
    help: 'Wall thickness in millimetres: minimum or average wall per the governing standard and the order.',
    lead: true,
  },
  { key: 'wallIn', label: 'Wall (in)', help: 'The same wall thickness in inches.', lead: true },
  {
    key: 'minWallMm',
    label: 'Min. wall (mm)',
    help: 'Minimum wall thickness in millimetres.',
    lead: true,
  },
  {
    key: 'minWallIn',
    label: 'Min. wall (in)',
    help: 'The same minimum wall in inches.',
    lead: true,
  },
  { key: 'idMm', label: 'I.D. (mm)', help: 'Inside diameter in millimetres.', lead: true },
  { key: 'finType', label: 'Fin type', help: 'Fin form on this row, as published.', lead: true },
  {
    key: 'finOdMm',
    label: 'Fin O.D. (mm)',
    help: 'Outside diameter over the fins in millimetres.',
    lead: true,
  },
  {
    key: 'finSize',
    label: 'Fin size (mm)',
    help: 'Fin plate size in millimetres, as published.',
    lead: true,
  },
  {
    key: 'finHeightMm',
    label: 'Fin height (mm)',
    help: 'Height of the fin above the tube surface in millimetres.',
    lead: true,
  },
  {
    key: 'finThicknessMm',
    label: 'Fin thickness (mm)',
    help: 'Fin strip or plate thickness in millimetres.',
    lead: true,
  },
  {
    key: 'fpi',
    label: 'Fins per inch',
    help: 'Fin density in fins per inch; a band means any density in it can be made.',
    lead: true,
  },
  {
    key: 'finsPerM',
    label: 'Fins per metre',
    help: 'The same fin density in fins per metre.',
    lead: true,
  },
  {
    key: 'finPitchMm',
    label: 'Fin pitch (mm)',
    help: 'Distance between fins in millimetres.',
    lead: true,
  },
  {
    key: 'segmentWidthMm',
    label: 'Segment width (mm)',
    help: 'Width of each segment on a serrated (segmented) fin, in millimetres.',
    lead: true,
  },
  {
    key: 'rootDiaMm',
    label: 'Root dia. (mm)',
    help: 'Diameter at the root of the fins, in millimetres.',
    lead: true,
  },
  {
    key: 'wallUnderFinMm',
    label: 'Wall under fin (mm)',
    help: 'Average wall thickness under the fins, in millimetres.',
    lead: true,
  },
  {
    key: 'grooveHeightMm',
    label: 'Groove height (mm)',
    help: 'Height of the internal grooves, in millimetres.',
    lead: true,
  },
  { key: 'grooves', label: 'Grooves', help: 'Number of internal grooves.', lead: true },
  {
    key: 'helixDeg',
    label: 'Helix angle (°)',
    help: 'Helix angle of the internal grooves, in degrees.',
    lead: true,
  },
  {
    key: 'outsideAreaM2m',
    label: 'Outside area (m²/m)',
    help: 'Outside surface area per metre of finned length.',
    lead: true,
  },
  { key: 'studDiaMm', label: 'Stud dia. (mm)', help: 'Stud diameter in millimetres.', lead: true },
  {
    key: 'studDiaIn',
    label: 'Stud dia. (in)',
    help: 'The same stud diameter in inches.',
    lead: true,
  },
  {
    key: 'studHeightMm',
    label: 'Stud height (mm)',
    help: 'Stud height above the tube surface, in millimetres.',
    lead: true,
  },
  {
    key: 'rowSpacingMm',
    label: 'Row spacing (mm)',
    help: 'Distance between stud rows along the tube, in millimetres.',
    lead: true,
  },
  {
    key: 'rowsPerM',
    label: 'Rows per metre',
    help: 'Stud rows per metre of studded length.',
    lead: true,
  },
  {
    key: 'coatingMm',
    label: 'Coating (mm)',
    help: 'Coating thickness in millimetres.',
    lead: true,
  },
  {
    key: 'overallOdMm',
    label: 'O.D. over coating (mm)',
    help: 'Outside diameter over the coating, in millimetres.',
    lead: true,
  },
  {
    key: 'ctcSrMm',
    label: 'Short radius, C-to-C (mm)',
    help: 'Centre-to-centre distance of a short-radius 180° return, per ASME B16.9.',
    lead: true,
  },
  {
    key: 'btfSrMm',
    label: 'Short radius, back to face (mm)',
    help: 'Back-to-face distance of a short-radius 180° return, per ASME B16.9.',
    lead: true,
  },
  {
    key: 'ctcLrMm',
    label: 'Long radius, C-to-C (mm)',
    help: 'Centre-to-centre distance of a long-radius 180° return, per ASME B16.9.',
    lead: true,
  },
  {
    key: 'btfLrMm',
    label: 'Long radius, back to face (mm)',
    help: 'Back-to-face distance of a long-radius 180° return, per ASME B16.9.',
    lead: true,
  },
  {
    key: 'weightLbFt',
    label: 'Nominal weight (lb/ft)',
    help: 'Nominal weight per foot with threads and couplings (non-upset), as the standard lists it.',
    lead: true,
  },
  {
    key: 'weightUpsetLbFt',
    label: 'Upset weight (lb/ft)',
    help: 'Nominal weight per foot with external-upset ends.',
    lead: true,
  },
  {
    key: 'weightPlainEndLbFt',
    label: 'Plain-end weight (lb/ft)',
    help: 'Weight per foot of plain-end pipe.',
    lead: true,
  },
  {
    key: 'grades',
    label: 'Grades',
    help: 'Steel grades this size is listed in, as the standard publishes them.',
  },
  { key: 'coilLength', label: 'Coil length', help: 'Length supplied in one coil, as published.' },
  {
    key: 'tubeMaterial',
    label: 'Material',
    help: 'Tube materials this size is made in, as published.',
  },
  { key: 'finish', label: 'Finish', help: 'Surface finish or coating, as published.' },
  {
    key: 'maxLengthM',
    label: 'Max. length (m)',
    help: 'Longest single length usually made, in metres; longer on request.',
  },
]

/** Keys only a tube or pipe row carries. Checked first: no other table has them. */
const TUBE_MARKERS: readonly TubeTextKey[] = [
  'odMm',
  'odIn',
  'nps',
  'bwg',
  'baseTube',
  'finOdMm',
  'studDiaMm',
]

/** Valve rows lead with size, DN, class and port. See `ValveDimensionKey`. */
export const VALVE_TEXT_COLUMNS: readonly VariantTextColumn[] = [
  {
    key: 'model',
    label: 'Model',
    help: 'Manufacturer model code, where one listing covers several models.',
    lead: true,
  },
  {
    key: 'type',
    label: 'Type',
    help: 'Valve type of this row, where one listing covers several.',
    lead: true,
  },
  { key: 'size', label: 'Size', help: 'Nominal pipe size (NPS), as published.', lead: true },
  { key: 'dn', label: 'DN', help: 'Nominal diameter (DN), as published.', lead: true },
  {
    key: 'pressureClass',
    label: 'Class',
    help: 'Pressure class or working pressure the row is built to (ASME Class, PN or psi), as published.',
    lead: true,
  },
  {
    key: 'setRange',
    label: 'Set range',
    help: 'Range the relief pressure can be set within, as published. It is not the body rating.',
    lead: true,
  },
  { key: 'port', label: 'Port', help: 'Full bore or reduced bore, as published.', lead: true },
  {
    key: 'ends',
    label: 'End connections',
    help: 'Inlet and outlet end connections, as published.',
    lead: true,
  },
  {
    key: 'service',
    label: 'Service',
    help: 'Service trim — standard, sour gas (H2S), waterflood, low temperature — as published.',
    lead: true,
  },
]

const VALVE_LENGTH_COLUMNS: readonly VariantColumn[] = [
  {
    key: 'lFf',
    label: 'Face to face',
    unit: 'mm',
    help: 'Face-to-face length of a wafer or lug body, which sits between the pipe flanges, as published.',
  },
  {
    key: 'lRf',
    label: 'L (RF)',
    unit: 'mm',
    help: 'Face-to-face length with raised-face flanged ends, as published.',
  },
  {
    key: 'lRtj',
    label: 'L (RTJ)',
    unit: 'mm',
    help: 'Face-to-face length with ring-type-joint flanged ends, as published.',
  },
  {
    key: 'lBw',
    label: 'L (BW)',
    unit: 'mm',
    help: 'End-to-end length with butt-weld ends, as published.',
  },
]

const VALVE_WEIGHT_COLUMNS: readonly VariantColumn[] = [
  {
    key: 'weightRfKg',
    label: 'Weight (flanged)',
    unit: 'kg',
    help: 'Weight with flanged ends, as published.',
    grouped: true,
  },
  {
    key: 'weightBwKg',
    label: 'Weight (BW)',
    unit: 'kg',
    help: 'Weight with butt-weld ends, as published.',
    grouped: true,
  },
  {
    key: 'weightKg',
    label: 'Weight',
    unit: 'kg',
    help: 'Weight as the manufacturer publishes it.',
    grouped: true,
  },
]

/** Keys only a valve row carries. Checked before the lifting markers, since a valve row also has `size`. */
const VALVE_MARKERS: ReadonlySet<string> = new Set<string>([
  'pressureClass',
  'dn',
  'lFf',
  'lRf',
  'lRtj',
  'lBw',
  'setRange',
  'ends',
  'service',
])

const LIFTING_MARKERS: ReadonlySet<string> = new Set<string>([
  ...LIFTING_LOAD_COLUMNS.map((c) => c.key),
  ...LIFTING_PERFORMANCE_COLUMNS.map((c) => c.key),
  'size',
])

/**
 * What a qualifier after `@` means. Some sources split one load column several
 * ways — a rope's breaking load by wire grade and core, a sling's WLL by hitch,
 * anchor chain by grade U1–U3, offshore mooring chain by grade ORQ and R3–R5
 * (IACS UR W22), fibre rope by ISO 2307 and MEG4 — so the key
 * carries the split and the heading reads "Min breaking load, 1770 grade, fibre
 * core". A qualifier missing from this map is dropped, like any unknown key.
 */
export const QUALIFIER_LABELS: Readonly<Record<string, string>> = {
  a0: 'at 0°',
  a90: 'at 90°',
  upto90: 'up to 90°',
  a90to120: '90–120°',
  vertical: 'vertical',
  choker: 'choker',
  basket: 'basket',
  // A spreader beam's chart is read by the top sling angle, measured from the vertical (STV).
  stv45: '45° to vertical',
  stv30: '30° to vertical',
  stv20: '20° to vertical',
  fc: 'fibre core',
  iwrc: 'steel core',
  g1570: '1570 grade',
  g1670: '1670 grade',
  g1770: '1770 grade',
  g1870: '1870 grade',
  g1960: '1960 grade',
  g2160: '2160 grade',
  g1570_fc: '1570 grade, fibre core',
  g1570_iwrc: '1570 grade, steel core',
  g1770_fc: '1770 grade, fibre core',
  g1770_iwrc: '1770 grade, steel core',
  g1960_fc: '1960 grade, fibre core',
  g1960_iwrc: '1960 grade, steel core',
  g1180_1770: '1180/1770 grade',
  g1320_1620: '1320/1620 grade',
  g1370_1570: '1370/1570 grade',
  g1570_1770: '1570/1770 grade',
  g80: 'Grade 80',
  g100: 'Grade 100',
  galv: 'galvanized',
  ss304: '304 stainless',
  u1: 'grade U1',
  u2: 'grade U2',
  u3: 'grade U3',
  orq: 'grade ORQ',
  r3: 'grade R3',
  r3s: 'grade R3S',
  r4: 'grade R4',
  r4s: 'grade R4S',
  r5: 'grade R5',
  mooring1: 'mooring, one rope',
  mooring2: 'mooring, two ropes',
  towing: 'towing',
  iso: 'ISO 2307',
  meg4: 'MEG4 LDBF',
  type1_iso: 'type I, ISO 2307',
  type1_dry_iso: 'type I, dry, ISO 2307',
  type1_meg4: 'type I, MEG4 LDBF',
  type2_iso: 'type II, ISO 2307',
  type2_dry_iso: 'type II, dry, ISO 2307',
  type2_meg4: 'type II, MEG4 LDBF',
  pp: 'polypropylene',
  ppMulti: 'PP multifilament',
  pe: 'polyethylene',
  polyester: 'polyester',
  nylon: 'nylon',
  polyolefin: 'polyolefin',
  mixed: 'polyester/polyolefin',
  paPes: 'polyamide/polyester',
}
const QUALIFIER_ORDER = Object.keys(QUALIFIER_LABELS)

/**
 * A drawing letter the registry does not list — `A1`, `d2`, `Ø1`, `Lp` (L′),
 * `RMax`, and the few two-letter labels rigging drawings print (TA, SW1…).
 * Bounded on purpose: an arbitrary short key is still dropped, not printed.
 */
export const DRAWING_LETTER =
  /^(?:Ø[A-Za-z]?\d{0,2}p?|[A-Za-z]\d{0,2}p?|[A-Za-z](?:Max|Min)|TA|TB|TL|NV|SW[12]|HC|HW|ad|bi|ch|dk)$/

function letterLabel(key: string): string {
  return key.replace(/(Max|Min)$/, (m) => ` ${m.toLowerCase()}`).replace(/p$/, '′')
}

/** Natural order for letters the registry does not list: A, A1, A2, a, a1, B… then Ø. */
function letterSort(a: string, b: string): number {
  const k = (s: string) => {
    const phi = s.startsWith('Ø') ? 1 : 0
    const body = s.replace(/^Ø/, '')
    const ch = body.charAt(0)
    const n = Number(/\d+/.exec(body)?.[0] ?? -1)
    return [
      phi,
      ch.toLowerCase(),
      ch === ch.toUpperCase() ? 0 : 1,
      body.length > 1 && /[A-Za-z]/.test(body.charAt(1)) ? 1 : 0,
      n,
      body,
    ] as const
  }
  const ka = k(a)
  const kb = k(b)
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i]) return ka[i]! < kb[i]! ? -1 : 1
  }
  return 0
}

export type VariantLike = {
  partNumber: string
  hoseDash?: number | null
  hoseInch?: string | null
  hoseDn?: number | null
  portLabel?: string | null
  port2Label?: string | null
  port3Label?: string | null
  weightG?: number | null
  pressureBar?: number | null
  competitorBrand?: string | null
  competitorMpn?: string | null
  dimensions?: unknown
}

/** One threaded end of a fitting that has more than one. */
export type VariantEndColumn = {
  key: 'portLabel' | 'port2Label' | 'port3Label'
  label: string
  help: string
}

/**
 * The end columns a set of variants populates.
 *
 * A hose fitting has one port and gets a single column headed by what the
 * value is — `variantPortHeading` can read "thread" or "flange size" off the
 * value itself. An adapter has two or three ends and no such tell: `9/16"X18`
 * is the same thread on a JIC 37° male, an ORFS male and an SAE O-ring boss,
 * and only the seat differs. Naming those columns after a seat we cannot see
 * would be the guess this module exists to avoid, so they are numbered and the
 * listing's own title says which end is which.
 */
export function variantEndColumns(variants: readonly VariantLike[]): VariantEndColumn[] {
  const has2 = variants.some((v) => Boolean(v.port2Label))
  const has3 = variants.some((v) => Boolean(v.port3Label))
  if (!has2 && !has3) return []
  const help = 'Thread or flange nominal size at this end, exactly as the manufacturer prints it.'
  const cols: VariantEndColumn[] = [
    { key: 'portLabel', label: 'End 1', help },
    { key: 'port2Label', label: 'End 2', help },
  ]
  if (has3) cols.push({ key: 'port3Label', label: 'End 3', help })
  return cols
}

/** True when at least one variant carries a published weight. */
export function hasVariantWeights(variants: readonly VariantLike[]): boolean {
  return variants.some((v) => typeof v.weightG === 'number')
}

/** True when at least one variant carries a published working pressure. */
export function hasVariantPressures(variants: readonly VariantLike[]): boolean {
  return variants.some((v) => typeof v.pressureBar === 'number')
}

/**
 * Is this a table of hose, or of fittings?
 *
 * Read from the ROWS, not passed in by the page. A hose row carries at least
 * one of the hose-only columns; a fitting row never does. Deriving it means a
 * product cannot end up with hose data under a fitting's footnotes because
 * somebody forgot a prop — which matters, because one of those footnotes
 * offers every size in 316 stainless and that is nonsense on a rubber hose.
 */
export type VariantTableKind = 'hose' | 'fitting' | 'lifting' | 'equipment' | 'valve' | 'tube'

export function variantTableKind(variants: readonly VariantLike[]): VariantTableKind {
  const rawKeys = (v: VariantLike): string[] => {
    const raw = v.dimensions
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
    return Object.keys(raw)
  }
  // Tube first: its columns are all text and no other table carries them.
  if (variants.some((v) => TUBE_MARKERS.some((k) => variantText(v.dimensions, k) !== null)))
    return 'tube'
  // Valve next: a valve row carries `size` just as a rigging row does, and it is
  // the class, DN and face-to-face columns that say which one it is.
  if (variants.some((v) => rawKeys(v).some((k) => VALVE_MARKERS.has(k)))) return 'valve'
  // Lifting next: a chain row carries `weightPerMetre` exactly as a hose row
  // does, and it is the load columns — which no hose or fitting ever has — that
  // say which one it is.
  const isLifting = variants.some((v) =>
    rawKeys(v).some((k) => LIFTING_MARKERS.has(k.split('@')[0]!))
  )
  if (isLifting) return 'lifting'
  // A pump, motor or cylinder: rated by displacement, bore, stroke or speed —
  // keys no fitting or hose row carries.
  const isEquipment = variants.some(
    (v) =>
      Object.keys(variantDimensions(v.dimensions)).some((k) => EQUIPMENT_MARKERS.has(k)) ||
      [...EQUIPMENT_TEXT_MARKERS].some(
        (k) => variantText(v.dimensions, k as VariantTextKey) !== null
      )
  )
  if (isEquipment) return 'equipment'
  const hoseKeys: VariantDimensionKey[] = [
    'hoseOD',
    'burstPressure',
    'vacuum',
    'bendRadius',
    'weightPerMetre',
    'tensileKg',
  ]
  const isHose = variants.some((v) => {
    const dims = variantDimensions(v.dimensions)
    return hoseKeys.some((k) => k in dims)
  })
  return isHose ? 'hose' : 'fitting'
}

/** Narrow `dimensions` jsonb to a numeric record without trusting its shape. */
export function variantDimensions(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN
    if (Number.isFinite(n)) out[k] = n
  }
  return out
}

/** Narrow one `dimensions` entry to a string, for the text columns. */
export function variantText(value: unknown, key: VariantTextKey): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = (value as Record<string, unknown>)[key]
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}

/** Text columns this set of variants populates, in canonical order. */
export function variantTextColumns(variants: readonly VariantLike[]): VariantTextColumn[] {
  const kind = variantTableKind(variants)
  const registry =
    kind === 'tube'
      ? TUBE_TEXT_COLUMNS
      : kind === 'valve'
        ? VALVE_TEXT_COLUMNS
        : kind === 'lifting'
          ? LIFTING_TEXT_COLUMNS
          : VARIANT_TEXT_COLUMNS
  return registry.filter((c) => variants.some((v) => variantText(v.dimensions, c.key)))
}

/**
 * The dimension columns this set of variants actually populates, in canonical
 * order. A key no variant carries is dropped rather than rendered empty; a key
 * we have no label for is dropped rather than shown raw.
 */
export function variantDimensionColumns(variants: readonly VariantLike[]): VariantColumn[] {
  const present = new Set<string>()
  for (const v of variants) {
    for (const k of Object.keys(variantDimensions(v.dimensions))) present.add(k)
  }
  const kind = variantTableKind(variants)
  // A tube row is all text — see `TubeTextKey`.
  if (kind === 'tube') return []
  if (kind === 'valve') {
    // Named lengths, then whatever drawing letters the rows carry, then weights.
    const named = new Set<string>(
      [...VALVE_LENGTH_COLUMNS, ...VALVE_WEIGHT_COLUMNS].map((c) => c.key)
    )
    const letters = [...present]
      .filter((k) => !named.has(k) && DRAWING_LETTER.test(k))
      .sort(letterSort)
      .map((k) => letter(k, letterLabel(k)))
    return [
      ...VALVE_LENGTH_COLUMNS.filter((c) => present.has(c.key)),
      ...letters,
      ...VALVE_WEIGHT_COLUMNS.filter((c) => present.has(c.key)),
    ]
  }
  if (kind !== 'lifting') {
    return VARIANT_DIMENSION_COLUMNS.filter((c) => present.has(c.key))
  }
  // Each named column, followed by its qualified splits in qualifier order.
  const withSplits = (cols: readonly VariantColumn[]): VariantColumn[] =>
    cols.flatMap((c) => {
      const out: VariantColumn[] = present.has(c.key) ? [c] : []
      const splits = [...present]
        .filter((k) => k.startsWith(`${c.key}@`))
        .map((k) => ({ k, q: k.slice(c.key.length + 1) }))
        .filter(({ q }) => q in QUALIFIER_LABELS)
        .sort((x, y) => QUALIFIER_ORDER.indexOf(x.q) - QUALIFIER_ORDER.indexOf(y.q))
      for (const { k, q } of splits)
        out.push({ ...c, key: k, label: `${c.label}, ${QUALIFIER_LABELS[q]}` })
      return out
    })
  const named = new Set<string>(LIFTING_DIMENSION_COLUMNS.map((c) => c.key))
  // A letter the registry does not list may still be split by a qualifier — a
  // swivel shackle's pin d1 differs between grade 2 and grade 3 (`d1@u2`,
  // `d1@u3`). The base letter decides the order, the qualifier the label.
  const extraLetters = [...present]
    .filter((k) => {
      const [base, q, ...rest] = k.split('@')
      if (named.has(base!) || rest.length || !DRAWING_LETTER.test(base!)) return false
      return q === undefined || q in QUALIFIER_LABELS
    })
    .sort((a, b) => {
      const [ba, qa] = a.split('@'),
        [bb, qb] = b.split('@')
      return ba === bb
        ? QUALIFIER_ORDER.indexOf(qa ?? '') - QUALIFIER_ORDER.indexOf(qb ?? '')
        : letterSort(ba!, bb!)
    })
    .map((k) => {
      const [base, q] = k.split('@')
      return letter(k, q ? `${letterLabel(base!)}, ${QUALIFIER_LABELS[q]}` : letterLabel(base!))
    })
  return [
    ...withSplits(LIFTING_LOAD_COLUMNS),
    ...withSplits(LIFTING_PERFORMANCE_COLUMNS),
    ...withSplits(LIFTING_GEOMETRY_COLUMNS),
    ...withSplits(LIFTING_LETTER_COLUMNS),
    ...extraLetters,
    ...withSplits(LIFTING_WEIGHT_COLUMNS),
  ]
}

/**
 * Heading suffix for a column: `WLL (t)`, `Falls` — a count carries no unit.
 */
export function variantColumnUnit(column: VariantColumn): string | null {
  return column.unit === '' ? null : column.unit
}

/**
 * Heading for the port column.
 *
 * A port value is either a thread — `1/4"-18`, `G1/2"-14`, `M18X1.5`, carrying
 * a pitch or an `M` prefix — or a flange nominal size, which is a bare inch
 * fraction (`3/4"`) or says flange. A single-ended tube fitting — a cap, plug,
 * nut or sleeve — names the tube it fits (`1/16" tube`, `6 mm tube`). The
 * distinction is visible in the value itself, so it does not need storing.
 * A gauge scale (`0–160 psi`) is a range. Anything else that is not a thread
 * (`3/16" SAE 45° flare`) gets the neutral
 * `Size`, and an empty or mixed set falls back to `Port` rather than picking a
 * side.
 */
export function variantPortHeading(variants: readonly VariantLike[]): string {
  const labels = variants.map((v) => v.portLabel?.trim()).filter((l): l is string => Boolean(l))
  if (labels.length === 0) return 'Port'
  // A hammer union names a pipe end, not a port: `2" butt weld, Sch XXS` or
  // `3" LP thread`. That is visible in the value, same as the thread test
  // below, so it does not need storing either.
  const isPipeEnd = (l: string) => /\b(butt weld|socket weld|lp thread|line pipe|npt)\b/i.test(l)
  if (labels.every(isPipeEnd)) return 'End connection'
  // A gauge is chosen by its scale: `0–160 psi`, `30"Hg vac – 0 – 150 psi`.
  const isRange = (l: string) =>
    /\b(psi|bar|kpa|mpa)\b|"\s*hg\b/i.test(l) && !/["']\s*(npt|bsp)/i.test(l)
  if (labels.every(isRange)) return 'Range'
  // Checked before threads: `1/4" tube, push-in` carries a hyphen that is not a pitch.
  const isTube = (l: string) => /^[\d.\/\s-]+(?:"|mm)?\s*(?:o\.?d\.?\s*)?tube\b/i.test(l)
  if (labels.every(isTube)) return 'Tube size'
  const isThread = (l: string) => /^M\d/i.test(l) || l.includes('-')
  if (labels.every(isThread)) return 'Thread'
  const isFlange = (l: string) => /flange/i.test(l) || /^[\d.\/\s]+"?$/.test(l)
  if (labels.every(isFlange)) return 'Flange size'
  if (labels.every((l) => !isThread(l))) return 'Size'
  return 'Port'
}

/**
 * Heading for the size column.
 *
 * A hose fitting is ordered by the bore it crimps onto, and the catalogue
 * always states that bore as a dash size or a DN as well as an inch. A line
 * component — a hammer union, a pipe union — is ordered by nominal line size
 * and has neither. So the presence of `hoseDash` / `hoseDn` across the set is
 * what separates the two, and it is a property of the data rather than a
 * guess about the product.
 */
export function variantSizeHeading(variants: readonly VariantLike[]): string {
  const hasBoreCode = variants.some((v) => v.hoseDash != null || v.hoseDn != null)
  return hasBoreCode ? 'Hose bore' : 'Nominal size'
}

/** Indus's own part numbers all start `IH-`; a maker's code never does. */
const INDUS_PART_NUMBER = /^IH-/i

/**
 * Heading of the size table's part-number column, read off the rows rather
 * than the brand.
 *
 * The brand says whose product it is, not whose numbering the rows carry.
 * Parker, Enerpac or Tompkins listings carry the maker's own codes and are
 * headed with its name; MannTek, Sealfast and Sunpool listings are branded
 * but numbered `IH-…`, and "MannTek part no." over an Indus number is untrue.
 * A set that mixes the two, or a maker code with no maker to name, gets the
 * neutral "Part no." rather than a heading that is wrong for some rows.
 */
export function variantPartNumberHeading(
  variants: readonly Pick<VariantLike, 'partNumber'>[],
  brand: { slug: string; name: string } | null | undefined
): string {
  const indusRows = variants.filter((v) => INDUS_PART_NUMBER.test(v.partNumber)).length
  if (indusRows === variants.length) return 'Indus part no.'
  if (indusRows === 0 && brand && brand.slug !== 'indus') return `${brand.name} part no.`
  return 'Part no.'
}

/** True when at least one variant carries a competitor equivalent to show. */
export function hasVariantEquivalents(variants: readonly VariantLike[]): boolean {
  return variants.some((v) => Boolean(v.competitorMpn))
}

/**
 * The competitor brand shown in the equivalents column header. Returns null
 * when the rows disagree, so the header never asserts a single brand over a
 * mixed set.
 */
export function variantEquivalentBrand(variants: readonly VariantLike[]): string | null {
  const brands = new Set(
    variants.map((v) => v.competitorBrand).filter((b): b is string => Boolean(b))
  )
  return brands.size === 1 ? [...brands][0]! : null
}

/**
 * Compact "-08 · 1/2" · DN12" style hose label, skipping the parts a variant
 * does not carry. Returns null when it carries none of them.
 */
export function variantHoseLabel(v: VariantLike): string | null {
  const parts: string[] = []
  if (v.hoseDash != null) parts.push(`-${String(v.hoseDash).padStart(2, '0')}`)
  if (v.hoseInch) parts.push(v.hoseInch)
  if (v.hoseDn != null) parts.push(`DN${v.hoseDn}`)
  return parts.length > 0 ? parts.join(' · ') : null
}

/**
 * Bore range across a set of variants, in the `-04 to -24` form the
 * `nominal_size_range` spec field already uses elsewhere in the catalogue.
 */
export function variantBoreRange(variants: readonly VariantLike[]): string | null {
  const dashes = variants.map((v) => v.hoseDash).filter((d): d is number => typeof d === 'number')
  if (dashes.length === 0) return null
  const lo = Math.min(...dashes)
  const hi = Math.max(...dashes)
  const fmt = (n: number) => `-${String(n).padStart(2, '0')}`
  return lo === hi ? fmt(lo) : `${fmt(lo)} to ${fmt(hi)}`
}

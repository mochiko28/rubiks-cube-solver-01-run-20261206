// Integer WebAssembly kernel. The assembly uses i32 operands throughout.
// get/set infer local or global scope. load/store take a table name and an
// optional constant element index (e.g. EDGE_MOVES:4). At a dynamic index,
// the instructions explicitly scale the index to a byte address.
const tableGroups = [
  [1, { PC: 65000 * 2187, CS: 40320 * 24, ES: 40320 * 24,
        CJ: 40320 * 70, EJ: 40320 * 70, CD: 40320, TOP: 40320,
        EDGE_MOVES: 18 * 8, EDGE: 12, EDGE_BASE: 12, ROOT_EDGE: 12,
        SM: 16 * 18, UNDO: 16, ROT1: 18, ROT2: 18, INV: 18, FACE: 18,
        SECOND: 10, SECOND_FACE: 10, SECOND_INDEX: 18, PATH: 48, COMPOSED: 16 * 16 }],
  [2, { T: 2187 * 18, C: 40320 * 18, C2: 40320 * 10, E: 40320 * 10,
        P: 24 * 10, ST: 16 * 2187, IP: 40320, IS: 24, LEGAL2: 7,
        CORNER_BFS: 16 * 18 * 2187, FIXES: 65000, TOUCHED: 65000,
        SELECTED: 2187, COUNTS: 4096 }],
  [4, { F: 2048 * 18, S: 495 * 18, CLASSES: 495 * 2048, CANON: 16 * 192,
        LEGAL: 7, PRE1: 7, PRE2: 7, TRANSITIONS: 65000 * 18,
        MASKS: 2 * (1 << 22), MAPS: 60 * 3642 }],
];

const layout = {};
let cursor = 0;
for (const [width, tables] of tableGroups) {
  for (const [name, count] of Object.entries(tables)) {
    cursor = (cursor + width - 1) & -width;
    layout[name] = [cursor, width, count];
    cursor += width * count;
  }
}
// A depth-nine reducer needs only a unique move or a multiple-move marker.
// Use the existing page padding for its transient 18-by-256 update table.
const terminalUpdateBytes = 18 * 256;
const terminalUpdate = cursor;
const pages = Math.ceil((cursor + terminalUpdateBytes) / 65536);
const homeCoordinate = 494 << 23;

const globals = {
  budget: 0, premove_count: 0, target: 0, allow_short: 0, cross_axis: 0,
  phase_two_margin: 0, root_corner: 0, root_axis1: 0, root_axis2: 0,
  view_maps: 0, maps_axis1: 0, maps_axis2: 0, edge_word: -1,
  corner_word: -1, axis_word: -1, axis_start1: 0, axis_start2: 0,
  premove_corner: 0, partner: 0, premove_word: 0,
};

const exportsList = [
  'reducers', 'build_phase_one', 'seed_two', 'split', 'work_left',
  'word_used', 'pair_distances',
];

// Inline instruction sequences. Braces delimit the argument sequences.
const inline = {
  enqueue_pair: ['offset', `
    get i get offset add load16 set u
    get j get offset add load16 set v
    get dist get u get width mul add get v add set y
    get y load8 const 255 eq if
      get y get d store8
      get scratch get tail const 2 shl add get u const 7 shl get v or store32
      get tail const 1 add set tail
    end
  `],
  terminal_destination: ['selected', `
    get canonical get corner get selected load SELECTED const 1 shl add load CORNER_BFS add
  `],
  finish_transition: ['selected', `
    get canonical get corner get selected load SELECTED const 1 shl add load CORNER_BFS add set to
    get to get update get to load PC add load8 store PC
  `],
  move_coord: ['x m', `get x const 0xfff and const 18 mul get m add const 1 shl load T get x const 12 shr_u const 2047 and const 18 mul get m add const 2 shl load F or get x const 23 shr_u const 18 mul get m add const 2 shl load S or`],
  canonical_index: ['row twist', `get row const 4 shr_u get row const 15 and const 2187 mul get twist add const 1 shl load ST add`],
  depth: ['code', `get code const 205 mul const 12 shr_u`],
  translate: ['raw maps', `get maps const 2 get raw const 0xfff and mul add load16 get maps const 0x1118 add const 4 get raw const 12 shr_u const 2047 and mul add load32 or get maps const 0x3118 add const 4 get raw const 23 shr_u mul add load32 or`],
};

// Function order and local declaration order determine their binary indices.
const functions = [
  ['phase_code', 'x', 'row', `
    get x const 12 shr_u const 2 shl load CLASSES set row
    canonical_index { get row } { get x const 0xfff and } load PC return
  `],
  ['mask_slot', 'index', 'slot', `
    get index const 0x9e3779b1 mul const 10 shr_u set slot
    block loop
      const 2 get slot mul const 1 add const 2 shl load MASKS if.i32 const 2 get slot mul const 2 shl load MASKS get index ne else const 0 end eqz br_if 1
      get slot const 1 add const 0x3fffff and set slot
      br 0
    end end
    get slot return
  `],
  ['reducers', 'x move', 'row frame slot mask start', `
    get x const 12 shr_u const 2 shl load CLASSES set row
    get row const 15 and load UNDO set frame
    get move const 18 ne if
      const 1 get frame const 18 mul get move add load SM shl return
    end
    canonical_index { get row } { get x const 0xfff and } call mask_slot set slot
    const 2 get slot mul const 1 add const 2 shl load MASKS set mask
    get frame const 192 mul set start
    get start get mask const 63 and add const 2 shl load CANON get start const 64 add get mask const 6 shr_u const 63 and add const 2 shl load CANON or get start const 128 add get mask const 12 shr_u add const 2 shl load CANON or return
  `],
  ['build_phase_one', 'rows', 'seed_row start d', `
    ;; The host provides symmetry, stabilizer, and class transitions in place.
    const HOME const 12 shr_u const 2 shl load CLASSES set seed_row
    canonical_index { get seed_row } { const 0 } set start
    get start const 0 store PC
    get start const 2187 div_s const 1 shl const 1 store TOUCHED
    const 1 set d
    block loop
      get d const 9 le_s eqz br_if 1
      get rows get d call phase_one_layer drop
      get d const 1 add set d
      br 0
    end end
  `],
  ['phase_one_layer', 'rows d', 'base_code prior multiple frontier next_frontier r origin count m transition canonical frame destination undo_move stabilizers fix offset code j added to old slot prior_mask', `
    get d const 20 mul set base_code
    get base_code const 20 sub set prior
    get base_code const 18 add set multiple
    const 1 get d const 1 sub shl set frontier
    const 1 get d shl set next_frontier
    const 0 set r
    block loop
      get r get rows lt_s eqz br_if 1
      get r const 1 shl load TOUCHED get frontier and eqz if
        get r const 1 add set r
        br 1
      end
      get r const 2187 mul set origin
      get origin get prior call select_twists set count
      const 0 set m
      block loop
        get m const 18 lt_s eqz br_if 1
        get r const 18 mul get m add const 2 shl load TRANSITIONS set transition
        get transition const 4 shr_u set canonical
        get transition const 15 and set frame
        get canonical const 2187 div_s set destination
        get frame const 18 mul get m load INV add load SM set undo_move
        get destination const 1 shl load FIXES const 1 or set stabilizers
        block loop
          get stabilizers eqz br_if 1
          get stabilizers ctz set fix
          get stabilizers get stabilizers const 1 sub and set stabilizers
          get fix const 16 mul get frame add load COMPOSED const 18 mul get m add const 2187 mul set offset
          get base_code get fix const 18 mul get undo_move add load SM add set code
          get d const 9 eq if
            get count get canonical get offset get code const 180 sub call finish_transitions drop
          else
            const 0 set j
            const 0 set added
            block loop
              get j get count lt_s eqz br_if 1
              get canonical get offset get j const 1 shl load SELECTED add const 1 shl load CORNER_BFS add set to
              get to load PC set old
              get old const 255 eq if
                get to get code store PC
                get next_frontier set added
              else
                get old get base_code sub const 18 le_u if.i32 get old get code ne else const 0 end if
                  get to call mask_slot set slot
                  get old get multiple eq if.i32 const 2 get slot mul const 1 add const 2 shl load MASKS else const 1 get old get base_code sub shl end set prior_mask
                  const 2 get slot mul const 2 shl get to store MASKS
                  const 2 get slot mul const 1 add const 2 shl get prior_mask const 1 get code get base_code sub shl or store MASKS
                  get to get multiple store PC
                end
              end
              get j const 1 add set j
              br 0
            end end
            get destination const 1 shl get destination const 1 shl load TOUCHED get added or store TOUCHED
          end
          br 0
        end end
        get m const 1 add set m
        br 0
      end end
      get r const 1 add set r
      br 0
    end end
  `],
  ['select_twists', 'origin prior', 'count t mask | past span', `
    ;; Scan sixteen codes at once, then append the matching twist indices in order.
    get prior splat8 set past
    const 20 splat8 set span
    block loop
      get t const 2176 lt_u eqz br_if 1
      get origin get t add load128 PC get past sub8 get span lt8_u bitmask8 set mask
      block loop
        get mask eqz br_if 1
        get count const 1 shl get t get mask ctz add store SELECTED
        get count const 1 add set count
        get mask get mask const 1 sub and set mask
        br 0
      end end
      get t const 16 add set t
      br 0
    end end
    block loop
      get t const 2187 lt_u eqz br_if 1
      get origin get t add load PC get prior sub const 20 lt_u if
        get count const 1 shl get t store SELECTED
        get count const 1 add set count
      end
      get t const 1 add set t
      br 0
    end end
    get count return
  `],
  ['finish_transitions', 'count canonical offset move', 'j end bulk corner update to a b c e ac bc cc ec', `
    ;; Every contribution in this layer is a depth-nine reducing move.
    ;; The byte lookup folds each move into the stored code without branches.
    get count const 1 shl set end
    get end const -8 and set bulk
    get offset const 1 shl set corner
    const TERMINAL_UPDATE get move const 8 shl add set update
    block loop
      get j get bulk lt_u eqz br_if 1
      terminal_destination { get j } set a
      terminal_destination { get j const 2 add } set b
      terminal_destination { get j const 4 add } set c
      terminal_destination { get j const 6 add } set e
      ;; A fixed corner transformation is a permutation, so these four
      ;; destinations are distinct and can all be read before storing.
      get update get a load PC add load8 set ac
      get update get b load PC add load8 set bc
      get update get c load PC add load8 set cc
      get update get e load PC add load8 set ec
      get a get ac store PC
      get b get bc store PC
      get c get cc store PC
      get e get ec store PC
      get j const 8 add set j
      br 0
    end end
    block loop
      get j get end lt_u eqz br_if 1
      finish_transition { get j }
      get j const 2 add set j
      br 0
    end end
  `],
  ['phase_two', 'c e p d last at', 'mask cr er pr m end', `
    get budget const 0 le_s if
      const 0 const 1 sub return
    end
    get budget const 1 sub set budget
    get c get e or get p or eqz if
      get at return
    end
    get d eqz if.i32 const 1 else get c const 24 mul get p add load CS get d gt_s if.i32 const 1 else get e const 24 mul get p add load ES get d gt_s if.i32 const 1 else get c const 70 mul get e load TOP add load CJ get d gt_s if.i32 const 1 else get e const 70 mul get c load TOP add load EJ get d gt_s end end end end if
      const 0 const 1 sub return
    end
    get last const 1 shl load LEGAL2 set mask
    get c const 10 mul set cr
    get e const 10 mul set er
    get p const 10 mul set pr
    block loop
      get mask eqz br_if 1
      get mask ctz set m
      get mask get mask const 1 sub and set mask
      get cr get m add const 1 shl load C2 get er get m add const 1 shl load E get pr get m add const 1 shl load P get d const 1 sub get m load SECOND_FACE get at const 1 add call phase_two set end
      get end const 0 ge_s if
        get at get m load SECOND store PATH
        get end return
      end
      br 0
    end end
    const 0 const 1 sub return
  `],
  ['seed_two', 'c e p d at available', '', `
    get available set budget
    get c get e get p get d const 6 get at call phase_two return
  `],
  ['move_edges', 'move', 'row a b c d', `
    get move const 8 mul set row
    get row const 4 add load EDGE_MOVES load EDGE set a
    get row const 5 add load EDGE_MOVES load EDGE set b
    get row const 6 add load EDGE_MOVES load EDGE set c
    get row const 7 add load EDGE_MOVES load EDGE set d
    get row load EDGE_MOVES get a store EDGE
    get row const 1 add load EDGE_MOVES get b store EDGE
    get row const 2 add load EDGE_MOVES get c store EDGE
    get row const 3 add load EDGE_MOVES get d store EDGE
  `],
  ['rank_edges', 'start count', 'seen rank i piece', `
    const 0 set seen
    const 0 set rank
    const 0 set i
    block loop
      get i get count lt_s eqz br_if 1
      get start get i add load EDGE set piece
      get rank get i const 1 add mul get seen get piece shr_u popcnt add set rank
      get seen const 1 get piece shl or set seen
      get i const 1 add set i
      br 0
    end end
    get rank return
  `],
  ['leaf', 'c at', 'd alt_corner use_base use_alt i e p end m', `
    get target get at sub set d
    get partner if.i32 get c const 1 shl load IP const 18 mul get partner add const 1 shl load C const 1 shl load IP else const 0 end set alt_corner
    get c load CD get d le_s set use_base
    get partner if.i32 get alt_corner load CD get d le_s else const 0 end set use_alt
    get use_base eqz if.i32 get use_alt eqz else const 0 end if.i32 const 1 else get budget const 0 le_s end if
      const 0 const 1 sub return
    end
    get edge_word get premove_word ne if
      get premove_word set edge_word
      const 0 set i
      block loop
        get i const 12 lt_s eqz br_if 1
        get i get i store EDGE
        get i const 1 add set i
        br 0
      end end
      get premove_count set i
      block loop
        get i eqz br_if 1
        get i const 1 sub set i
        get premove_word get i const 5 mul shr_u const 31 and call move_edges drop
        br 0
      end end
      const 0 set i
      block loop
        get i const 12 lt_s eqz br_if 1
        get i get i load ROOT_EDGE load EDGE store EDGE_BASE
        get i const 1 add set i
        br 0
      end end
    end
    const 0 set i
    block loop
      get i const 12 lt_s eqz br_if 1
      get i get i load EDGE_BASE store EDGE
      get i const 1 add set i
      br 0
    end end
    const 0 set i
    block loop
      get i get at lt_s eqz br_if 1
      get i load PATH call move_edges drop
      get i const 1 add set i
      br 0
    end end
    const 0 const 8 call rank_edges set e
    const 8 const 4 call rank_edges set p
    get use_base if.i32 get c get e get p get d const 6 get at call phase_two else const 0 const 1 sub end set end
    get end const 0 ge_s if
      get end return
    end
    get use_alt if
      get partner load SECOND_INDEX set m
      get alt_corner get e const 1 shl load IP const 10 mul get m add const 1 shl load E const 1 shl load IP get p const 1 shl load IS const 10 mul get m add const 1 shl load P const 1 shl load IS get d const 6 get at call phase_two set end
      get end const 0 ge_s if
        get end const 64 or return
      end
    end
    const 0 const 1 sub return
  `],
  ['suffix', 'x code c last at d', 'h mask cutoff cr left end m y next_code', `
    depth { get code } set h
    get h eqz if.i32 get d eqz if.i32 const 1 else get allow_short end else const 0 end if
      get c get at call leaf set end
      get end const 0 ge_s if
        get end return
      end
    end
    get d eqz if.i32 const 1 else get d const 1 eq if.i32 get h get d lt_s else const 0 end end if
      const 0 const 1 sub return
    end
    get last const 2 shl load LEGAL set mask
    get h get d eq if
      get mask get x get code get d const 20 mul sub call reducers and set mask
    end
    get d const 20 mul set cutoff
    get d const 1 sub set d
    get c const 18 mul set cr
    get budget set left
    block loop
      get mask if.i32 get left const 0 gt_s else const 0 end eqz br_if 1
      get left const 1 sub set left
      get mask ctz set m
      get mask get mask const 1 sub and set mask
      get d if
        move_coord { get x } { get m } set y
        get y call phase_code set next_code
        get next_code get cutoff ge_s if
          br 2
        end
      end
      get at get m store PATH
      get left set budget
      get d if
        get y get next_code get cr get m add const 1 shl load C get m load FACE get at const 1 add get d call suffix set end
      else
        get cr get m add const 1 shl load C get at const 1 add call leaf set end
      end
      get end const 0 ge_s if
        get end return
      end
      get budget set left
      br 0
    end end
    get left set budget
    const 0 const 1 sub return
  `],
  ['suffix_axes', 'x code c last at d y z', 'h mask cutoff cr margin axis_cutoff check left end m child next_code next_y next_z next_corner next_face', `
    depth { get code } set h
    get h eqz if.i32 get allow_short else const 0 end if
      get c get at call leaf set end
      get end const 0 ge_s if
        get end return
      end
    end
    get last const 2 shl load LEGAL set mask
    get h get d eq if
      get mask get x get code get d const 20 mul sub call reducers and set mask
    end
    get d const 20 mul set cutoff
    get d const 1 sub set d
    get c const 18 mul set cr
    get d get phase_two_margin add set margin
    get margin const 1 add const 20 mul set axis_cutoff
    get d const 6 le_s if.i32 get margin const 9 le_s else const 0 end set check
    get budget set left
    block loop
      get mask if.i32 get left const 0 gt_s else const 0 end eqz br_if 1
      get left const 1 sub set left
      get mask ctz set m
      get mask get mask const 1 sub and set mask
      move_coord { get x } { get m } set child
      get child call phase_code set next_code
      get next_code get cutoff ge_s if
        br 1
      end
      move_coord { get y } { get m load ROT1 } set next_y
      get check if
        get left const 0 le_s if
          br 2
        end
        get left const 1 sub set left
        get next_y call phase_code get axis_cutoff ge_s if
          br 2
        end
      end
      move_coord { get z } { get m load ROT2 } set next_z
      get check if
        get left const 0 le_s if
          br 2
        end
        get left const 1 sub set left
        get next_z call phase_code get axis_cutoff ge_s if
          br 2
        end
      end
      get at get m store PATH
      get cr get m add const 1 shl load C set next_corner
      get m load FACE set next_face
      get left set budget
      get d const 5 eq if
        get child get next_code get next_corner get next_face get at const 1 add get d call suffix set end
      else
        get child get next_code get next_corner get next_face get at const 1 add get d get next_y get next_z call suffix_axes set end
      end
      get end const 0 ge_s if
        get end return
      end
      get budget set left
      br 0
    end end
    get left set budget
    const 0 const 1 sub return
  `],
  ['enter_suffix', 'x code last at word d', 'c i y z rest m', `
    get word set premove_word
    get corner_word get word ne if
      get word set corner_word
      get root_corner const 1 shl load IP set c
      get word set rest
      const 0 set i
      const 0 set partner
      block loop
        get i get premove_count lt_s eqz br_if 1
        get rest const 31 and set partner
        get c const 18 mul get partner load INV add const 1 shl load C set c
        get rest const 5 shr_u set rest
        get i const 1 add set i
        br 0
      end end
      get premove_count if
        get partner const 1 add set partner
      end
      get c const 1 shl load IP set premove_corner
    end
    get premove_corner set c
    const 0 set i
    block loop
      get i get at lt_s eqz br_if 1
      get c const 18 mul get i load PATH add const 1 shl load C set c
      get i const 1 add set i
      br 0
    end end
    get cross_axis eqz if
      get x get code get c get last get at get d call suffix return
    end
    get axis_word get word ne if
      get premove_count if
        get axis_word const 0 lt_s if.i32 const 0 else get premove_count const 1 sub const 31 get axis_word get word xor clz sub const 5 div_s sub end set i
        block loop
          get i get premove_count lt_s eqz br_if 1
          get word get premove_count get i sub const 1 sub const 5 mul shr_u const 31 and set m
          get i const 1 add const 2 shl move_coord { get i const 2 shl load PRE1 } { get m load ROT1 } store PRE1
          get i const 1 add const 2 shl move_coord { get i const 2 shl load PRE2 } { get m load ROT2 } store PRE2
          get i const 1 add set i
          br 0
        end end
        translate { get premove_count const 2 shl load PRE1 } { get maps_axis1 } set axis_start1
        translate { get premove_count const 2 shl load PRE2 } { get maps_axis2 } set axis_start2
      else
        get root_axis1 set axis_start1
        get root_axis2 set axis_start2
      end
      get word set axis_word
    end
    get axis_start1 set y
    get axis_start2 set z
    const 0 set i
    block loop
      get i get at lt_s eqz br_if 1
      get i load PATH set m
      move_coord { get y } { get m load ROT1 } set y
      move_coord { get z } { get m load ROT2 } set z
      get i const 1 add set i
      br 0
    end end
    get x get code get c get last get at get d get y get z call suffix_axes return
  `],
  ['prefix', 'x prefix_left last at word d', 'mask code row frame twist tr fr sr cutoff left m end t e next_code', `
    get prefix_left eqz if
      get budget const 1 sub set budget
      get x call phase_code set code
      get code get d const 1 add const 20 mul lt_s if
        get x get code get last get at get word get d call enter_suffix return
      end
      const 0 const 1 sub return
    end
    get last const 2 shl load LEGAL set mask
    get prefix_left const 1 eq if
      get budget const 1 sub set budget
      get x const 12 shr_u const 2 shl load CLASSES set row
      get row const 15 and set frame
      get x const 0xfff and set twist
      canonical_index { get row } { get twist } load PC set code
      get code const 255 eq if.i32 const 1 else get budget const 0 le_s end if
        const 0 const 1 sub return
      end
      get code const 180 sub const 18 lt_u if
        get mask const 1 get frame load UNDO const 18 mul get code add const 180 sub load SM shl and set mask
      end
      get twist const 18 mul set tr
      get x const 12 shr_u const 2047 and const 18 mul set fr
      get x const 23 shr_u const 18 mul set sr
      get d const 1 add const 20 mul set cutoff
      get budget set left
      block loop
        get mask if.i32 get left const 0 gt_s else const 0 end eqz br_if 1
        get mask ctz set m
        get mask get mask const 1 sub and set mask
        get at get m store PATH
        get tr get m add const 1 shl load T set t
        get fr get m add const 2 shl load F get sr get m add const 2 shl load S or set e
        get left const 1 sub set left
        get e const 12 shr_u const 2 shl load CLASSES set row
        canonical_index { get row } { get t } load PC set next_code
        get next_code get cutoff lt_s if
          get left set budget
          get t get e or get next_code get m load FACE get at const 1 add get word get d call enter_suffix set end
          get end const 0 ge_s if
            get end return
          end
          get budget set left
        end
        br 0
      end end
      get left set budget
      const 0 const 1 sub return
    end
    block loop
      get mask eqz br_if 1
      get mask ctz set m
      get mask get mask const 1 sub and set mask
      get at get m store PATH
      move_coord { get x } { get m } get prefix_left const 1 sub get m load FACE get at const 1 add get word get d call prefix set end
      get end const 0 ge_s if
        get end return
      end
      get budget const 0 le_s if
        br 2
      end
      br 0
    end end
    const 0 const 1 sub return
  `],
  ['walk', 'raw word last left extra d', 'mask m next_raw next_word end', `
    get last const 6 eq if.i32 const 1 const 3 shl const 1 const 6 shl or const 1 const 12 shl or const 1 const 15 shl or else get last const 2 shl load LEGAL end set mask
    block loop
      get mask eqz br_if 1
      get mask ctz set m
      get mask get mask const 1 sub and set mask
      move_coord { get raw } { get m } set next_raw
      get word const 5 shl get m or set next_word
      get left const 1 gt_s if
        get next_raw get next_word get m load FACE get left const 1 sub get extra get d call walk set end
      else
        translate { get next_raw } { get view_maps } get extra const 6 const 0 get next_word get d call prefix set end
      end
      get end const 0 ge_s if
        get end return
      end
      get budget const 0 le_s if
        br 2
      end
      br 0
    end end
    const 0 const 1 sub return
  `],
  ['split', 'x c b limit short use_axes a1 a2 maps m1 m2 extra d margin available', '', `
    get available set budget
    get c set root_corner
    get b set premove_count
    get limit set target
    get short set allow_short
    get use_axes set cross_axis
    get a1 set root_axis1
    get a2 set root_axis2
    get maps set view_maps
    get m1 set maps_axis1
    get m2 set maps_axis2
    get margin set phase_two_margin
    const 0 const 1 sub set edge_word
    const 0 const 1 sub set corner_word
    const 0 const 1 sub set axis_word
    get b if
      const HOME const 0 const 6 get b get extra get d call walk return
    end
    get x get extra const 6 const 0 const 0 get d call prefix return
  `],
  ['work_left', '', '', `
    get budget return
  `],
  ['word_used', '', '', `
    get premove_word return
  `],
  ['pair_distances', 'a b dist width', 'scratch head tail d end x i j u v y', `
    ;; The region for phase-one codes is still unused at this point.
    const PC set scratch
    get dist const 0 store8
    get scratch const 0 store32
    const 0 set head
    const 1 set tail
    const 0 set d
    block loop
      get head get tail lt_s eqz br_if 1
      get tail set end
      get d const 1 add set d
      block loop
        get head get end lt_s eqz br_if 1
        get scratch const 4 get head mul add load32 set x
        get a const 20 get x const 7 shr_u mul add set i
        get b const 20 get x const 127 and mul add set j
        enqueue_pair { const 0 }
        enqueue_pair { const 2 }
        enqueue_pair { const 4 }
        enqueue_pair { const 6 }
        enqueue_pair { const 8 }
        enqueue_pair { const 10 }
        enqueue_pair { const 12 }
        enqueue_pair { const 14 }
        enqueue_pair { const 16 }
        enqueue_pair { const 18 }
        get head const 1 add set head
        br 0
      end end
      br 0
    end end
  `],
];

// WebAssembly binary encoding. Opcode names omit the i32 prefix, and
// structured control instructions specify whether they leave an i32 result.
const opcodes = {
  else: 0x05, end: 0x0b, return: 0x0f, drop: 0x1a,
  eqz: 0x45, eq: 0x46, ne: 0x47, lt_s: 0x48, lt_u: 0x49, gt_s: 0x4a,
  le_s: 0x4c, le_u: 0x4d, ge_s: 0x4e,
  clz: 0x67, ctz: 0x68, popcnt: 0x69, add: 0x6a, sub: 0x6b, mul: 0x6c,
  div_s: 0x6d, div_u: 0x6e, rem_s: 0x6f, rem_u: 0x70, and: 0x71, or: 0x72,
  xor: 0x73, shl: 0x74, shr_s: 0x75, shr_u: 0x76,
};
const loadCodes = { 1: 0x2d, 2: 0x2f, 4: 0x28 };
const storeCodes = { 1: 0x3a, 2: 0x3b, 4: 0x36 };
const rawMemory = {
  load8: [0x2d, 0], load16: [0x2f, 0], load32: [0x28, 0],
  store8: [0x3a, 0], store32: [0x36, 2],
};
const simd = { splat8: 0x0f, lt8_u: 0x26, bitmask8: 0x64, sub8: 0x71, load128: 0 };
const blocks = { block: [0x02, 0x40], loop: [0x03, 0x40],
                 if: [0x04, 0x40], 'if.i32': [0x04, 0x7f] };
const branches = { br: 0x0c, br_if: 0x0d };

function uleb(value) {
  const bytes = [];
  while (value >= 128) {
    bytes.push((value & 127) | 128);
    value >>>= 7;
  }
  bytes.push(value);
  return bytes;
}

function sleb(value) {
  const bytes = [];
  value |= 0;
  for (;;) {
    const digit = value & 127;
    value >>= 7;
    if ((value === 0 && digit < 64) || (value === -1 && digit >= 64)) {
      bytes.push(digit);
      return bytes;
    }
    bytes.push(digit | 128);
  }
}

const vector = entries => [...uleb(entries.length), ...entries.flat()];
const sized = bytes => [...uleb(bytes.length), ...bytes];
const wasmName = text => sized(Array.from(text, char => char.charCodeAt(0)));
const words = text => text.replace(/;;[^\n]*/g, '').match(/\S+/g) ?? [];
const macros = Object.fromEntries(Object.entries(inline).map(
  ([name, [params, code]]) => [name, [words(params), words(code)]]));
const globalNames = Object.keys(globals);
const functionNames = functions.map(([name]) => name);

function emit(tokens, locals, bindings = new Map()) {
  let position = 0;
  function readSequence() {
    const bytes = [];
    while (position < tokens.length) {
      const op = tokens[position++];
      if (op === '}') break;
      if (Object.hasOwn(opcodes, op)) {
        bytes.push(opcodes[op]);
      } else if (Object.hasOwn(simd, op)) {
        bytes.push(0xfd, ...uleb(simd[op]));
        if (op === 'load128') bytes.push(0, ...uleb(layout[tokens[position++]][0]));
      } else if (Object.hasOwn(blocks, op)) {
        bytes.push(...blocks[op]);
      } else if (Object.hasOwn(branches, op)) {
        bytes.push(branches[op], ...uleb(Number(tokens[position++])));
      } else if (Object.hasOwn(rawMemory, op)) {
        bytes.push(...rawMemory[op], 0);
      } else if (op === 'const') {
        const value = tokens[position++];
        const address = value === 'HOME' ? homeCoordinate
          : value === 'TERMINAL_UPDATE' ? terminalUpdate : layout[value]?.[0] ?? Number(value);
        bytes.push(0x41, ...sleb(address));
      } else if (op === 'get' || op === 'set') {
        const name = tokens[position++];
        if (bindings.has(name)) {
          bytes.push(...bindings.get(name));
        } else {
          const local = locals.indexOf(name);
          const index = local < 0 ? globalNames.indexOf(name) : local;
          if (index < 0) throw Error('Unknown variable ' + name);
          bytes.push((local < 0 ? 0x23 : 0x20) + Number(op === 'set'), ...uleb(index));
        }
      } else if (op === 'call') {
        const name = tokens[position++];
        const index = functionNames.indexOf(name);
        if (index < 0) throw Error('Unknown function ' + name);
        bytes.push(0x10, ...uleb(index));
      } else if (op === 'load' || op === 'store') {
        const [name, element = '0'] = tokens[position++].split(':');
        const [base, width] = layout[name];
        const opcode = (op === 'load' ? loadCodes : storeCodes)[width];
        bytes.push(opcode, Math.log2(width), ...uleb(base + width * Number(element)));
      } else if (Object.hasOwn(macros, op)) {
        const [params, code] = macros[op];
        const args = new Map();
        for (const param of params) {
          if (tokens[position++] !== '{') throw Error('Expected argument to ' + op);
          args.set(param, readSequence());
        }
        bytes.push(...emit(code, locals, args));
      } else {
        throw Error('Unknown opcode ' + op);
      }
    }
    return bytes;
  }
  return readSequence();
}

function assembleKernel() {
  const i32 = 0x7f;
  const params = functions.map(([, args]) => words(args));
  const arities = [...new Set(params.map(args => args.length))];
  const sections = [
    [1, vector(arities.map(arity => [0x60, ...uleb(arity), ...Array(arity).fill(i32), 1, i32]))],
    [2, vector([[...wasmName(''), ...wasmName('m'), 2, 0, ...uleb(pages)]])],
    [3, vector(params.map(args => uleb(arities.indexOf(args.length))))],
    [6, vector(Object.values(globals).map(value => [i32, 1, 0x41, ...sleb(value), 0x0b]))],
    [7, vector(exportsList.map(name => [...wasmName(name), 0, ...uleb(functionNames.indexOf(name))]))],
    [10, vector(functions.map(([, , names, code], index) => {
      const [scalars, vectors = []] = names.split('|').map(words);
      const locals = [...scalars, ...vectors];
      const declarations = vector([
        ...(scalars.length ? [[...uleb(scalars.length), i32]] : []),
        ...(vectors.length ? [[...uleb(vectors.length), 0x7b]] : []),
      ]);
      const body = emit(words(code), [...params[index], ...locals]);
      return sized([...declarations, ...body, 0x41, 0, 0x0b]);
    }))],
  ];
  // Magic number and version 1, followed by the ordered module sections.
  return Uint8Array.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...sections.flatMap(([id, bytes]) => [id, ...sized(bytes)])]);
}

module.exports = { assembleKernel, layout, pages, terminalUpdate, terminalUpdateBytes };

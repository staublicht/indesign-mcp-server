// Tool groups: used for the README tool reference (npm run docs) and for INDESIGN_TOOLS,
// which limits the tools the server lists, so the model reads a shorter tool list.
//
//   INDESIGN_TOOLS=documents,pages,text,styles      only these groups (plus batch)
//   INDESIGN_TOOLS=documents,render_preview         groups and single tool names can be mixed
//   unset, empty or "all"                           every tool (the default)

export const TOOL_GROUPS = [
  ['documents', 'Documents', ['get_document_info', 'create_document', 'open_document', 'save_document', 'close_document', 'list_open_documents', 'activate_document', 'view_document', 'zoom_to_page']],
  ['pages', 'Pages', ['add_page', 'delete_page', 'duplicate_page', 'navigate_to_page']],
  ['inspect', 'Seeing and measuring', ['render_preview', 'measure_text', 'list_page_items', 'get_object_info']],
  ['masters', 'Master pages, sections and page numbers', ['list_master_spreads', 'create_master_spread', 'rename_master_spread', 'delete_master_spread', 'apply_master_to_pages', 'set_master_margins_columns', 'override_master_item', 'set_page_numbering', 'list_sections']],
  ['text', 'Text frames and content', ['create_text_frame', 'edit_text_frame', 'set_story', 'list_text_frames', 'get_text_content', 'insert_markdown_text', 'find_replace_text', 'get_selected_objects', 'analyze_embedded_objects', 'thread_text_frames', 'list_text_threads', 'list_text_variables', 'create_text_variable', 'insert_text_variable']],
  ['typography', 'Text formatting and typography', ['apply_character_style_to_range', 'clear_overrides', 'fix_typography_in_selection', 'find_typography_issues', 'clean_imported_text', 'analyze_text_problems', 'list_grep_searches', 'list_fonts', 'set_document_language', 'set_style_language', 'list_languages']],
  ['styles', 'Styles', ['create_paragraph_style', 'modify_paragraph_style', 'apply_paragraph_style', 'create_character_style', 'modify_character_style', 'create_object_style', 'modify_object_style', 'apply_object_style', 'list_styles']],
  ['vector', 'Vector shapes and paths', ['create_path', 'create_path_from_svg', 'edit_path_points', 'create_line', 'create_polygon', 'convert_shape', 'set_corner_options', 'pathfinder']],
  ['fill', 'Fill, stroke and gradients', ['set_object_fill', 'set_object_stroke', 'create_gradient_swatch', 'set_gradient_feather', 'set_object_opacity', 'set_object_overprint']],
  ['objects', 'Objects and layout', ['create_rectangle', 'create_ellipse', 'set_object_geometry', 'rotate_object', 'delete_object', 'duplicate_object', 'send_to_back', 'bring_to_front', 'send_backward', 'bring_forward', 'group_objects', 'ungroup', 'align_objects', 'distribute_objects', 'set_text_frame_options']],
  ['images', 'Images and graphics', ['place_image', 'place_image_in_shape', 'place_graphic', 'create_graphic_from_svg', 'create_cmyk_pdf_shape']],
  ['colour', 'Colour', ['create_color_swatch', 'update_color_swatch', 'delete_color_swatch', 'list_color_swatches', 'apply_color', 'convert_rgb_to_cmyk']],
  ['tables', 'Tables', ['create_table', 'populate_table']],
  ['layers', 'Layers', ['create_layer', 'set_active_layer', 'list_layers']],
  ['export', 'Export and production', ['export_pdf', 'export_images', 'export_epub', 'package_document', 'preflight_document', 'data_merge']],
  ['utilities', 'Utilities', ['batch', 'execute_indesign_code']],
];

// Tools that are always listed, whatever INDESIGN_TOOLS says
const ALWAYS = ['batch'];

// Returns a predicate (toolName => boolean) for the INDESIGN_TOOLS value, plus warnings
// for entries that are neither a group nor a known tool.
export function toolFilter(spec, knownTools) {
  const entries = String(spec || '').split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!entries.length || entries.includes('all')) return { allows: () => true, warnings: [] };
  const allowed = new Set(ALWAYS);
  const warnings = [];
  const known = new Set(knownTools);
  for (const entry of entries) {
    const group = TOOL_GROUPS.find(([key]) => key === entry || (entry === 'color' && key === 'colour'));
    if (group) group[2].forEach((n) => allowed.add(n));
    else if (known.has(entry)) allowed.add(entry);
    else warnings.push(`INDESIGN_TOOLS: unknown group or tool "${entry}" (groups: ${TOOL_GROUPS.map(([k]) => k).join(', ')})`);
  }
  return { allows: (name) => allowed.has(name), warnings };
}

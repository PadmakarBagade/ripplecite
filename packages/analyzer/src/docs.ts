import type { ImpactGraphSnapshot } from './impact.js';
import type { InsightsAnalysisResult, InsightsInputFile } from './insights.js';

export type GeneratedDocType =
  | 'overview'
  | 'readme'
  | 'installation'
  | 'tech_stack'
  | 'folder_structure'
  | 'api_reference'
  | 'database_schema'
  | 'architecture'
  | 'onboarding';

export function buildMermaidArchitectureDiagram(graph: ImpactGraphSnapshot): string {
  const lines = ['flowchart LR'];
  const nodes = graph.nodes.slice(0, 40);
  const included = new Set(nodes.map((n) => n.stableKey));
  const safe = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_');
  const esc = (s: string) => s.replace(/"/g, "'");

  for (const n of nodes) {
    lines.push(`  ${safe(n.stableKey)}["${esc(n.label)} (${esc(n.layer)})"]`);
  }
  for (const e of graph.edges.slice(0, 80)) {
    if (!included.has(e.sourceKey) || !included.has(e.targetKey)) continue;
    lines.push(`  ${safe(e.sourceKey)} -->|"${esc(e.kind)}"| ${safe(e.targetKey)}`);
  }
  return lines.join('\n');
}

/**
 * Generates deterministic, evidence-backed Markdown documentation for all 9
 * SPEC.md §11 types without requiring an AI key. Unknown facts are explicitly
 * marked "not determined from the repository".
 */
export function generateDocumentFromGraph(params: {
  type: GeneratedDocType;
  repositoryName: string;
  files: readonly InsightsInputFile[];
  graph: ImpactGraphSnapshot;
  insights: InsightsAnalysisResult;
}): string {
  const { type, repositoryName, files, graph, insights } = params;
  const routes = graph.nodes.filter((n) => n.kind === 'route');
  const models = graph.nodes.filter((n) => n.kind === 'data_model');
  const folders = Array.from(
    new Set(
      files.map((f) => {
        const parts = f.path.split('/');
        return parts.length > 1 ? `${parts[0]}/` : '(root)';
      }),
    ),
  ).sort();

  const header = `# ${repositoryName} — ${type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}\n`;
  const sourceNote = `\n> Generated from extracted repository graph (${files.length} files, ${graph.nodes.length} nodes, ${graph.edges.length} edges). Unknown items are marked "not determined from the repository".\n`;

  switch (type) {
    case 'api_reference':
      return [
        header,
        sourceNote,
        '## Detected Routes',
        '',
        routes.length > 0
          ? routes.map((r) => `- \`${r.label}\` (${r.filePath ?? 'unknown source'})`).join('\n')
          : '_not determined from the repository_',
      ].join('\n');

    case 'database_schema':
      return [
        header,
        sourceNote,
        '## Detected Data Models',
        '',
        models.length > 0
          ? models.map((m) => `- **${m.label}** (${m.filePath ?? 'unknown source'})`).join('\n')
          : '_not determined from the repository_',
      ].join('\n');

    case 'architecture':
      return [
        header,
        sourceNote,
        '## Architecture Diagram (Mermaid)',
        '',
        '```mermaid',
        buildMermaidArchitectureDiagram(graph),
        '```',
        '',
        '## Most Depended-On Nodes',
        '',
        insights.mostDependedOn.length > 0
          ? insights.mostDependedOn
              .map((m) => `- \`${m.nodeKey}\` — ${m.dependents} incoming edge(s)`)
              .join('\n')
          : '_not determined from the repository_',
      ].join('\n');

    case 'tech_stack':
      return [
        header,
        sourceNote,
        '## Languages',
        '',
        insights.languages.length > 0
          ? insights.languages
              .map((l) => `- **${l.language}**: ${l.files} files, ${l.lines} lines`)
              .join('\n')
          : '_not determined from the repository_',
        '',
        '## Detected Frameworks',
        '',
        insights.frameworks.length > 0
          ? insights.frameworks
              .map((fw) => `- **${fw.name}** (evidence: \`${fw.evidenceFile}\`)`)
              .join('\n')
          : '_not determined from the repository_',
      ].join('\n');

    case 'folder_structure':
      return [
        header,
        sourceNote,
        '## Top-Level Structure',
        '',
        folders.length > 0
          ? folders.map((d) => `- \`${d}\``).join('\n')
          : '_not determined from the repository_',
      ].join('\n');

    case 'installation':
    case 'onboarding':
    case 'readme':
    case 'overview':
    default:
      return [
        header,
        sourceNote,
        '## Summary',
        '',
        `- Repository: \`${repositoryName}\``,
        `- Indexed files: ${files.length}`,
        `- Detected frameworks: ${
          insights.frameworks.length > 0
            ? insights.frameworks.map((fw) => fw.name).join(', ')
            : 'not determined from the repository'
        }`,
        `- Detected API routes: ${routes.length}`,
        `- Detected data models: ${models.length}`,
        '',
        '## Runtime Commands',
        '',
        '- Setup and start commands: _not determined from the repository_ (inspect manifest scripts directly).',
      ].join('\n');
  }
}

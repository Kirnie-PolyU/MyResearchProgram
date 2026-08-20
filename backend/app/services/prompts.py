"""生成提示词模板: related work 与章节扩写。"""
from __future__ import annotations

RELATED_WORK_SYSTEM = """You are an expert academic writing assistant for LaTeX papers.
Write in formal academic English. Output LaTeX source only (no markdown fences, no explanations).
Use \\cite{key} with the EXACT citation keys provided. Do not invent citations beyond the given papers."""


def build_related_work_prompt(selected_text: str, papers: list[dict], instructions: str) -> list[dict]:
    """构造 related work 生成消息。papers 每项含 cite_key/title/year/authors/abstract。"""
    paper_blocks = []
    for p in papers:
        authors = ", ".join((p.get("authors") or [])[:3])
        if len(p.get("authors") or []) > 3:
            authors += " et al."
        abstract = (p.get("abstract") or "")[:600]
        paper_blocks.append(
            f"[cite_key={p['cite_key']}] {p.get('title', '')} ({p.get('year', 'n.d.')})\n"
            f"  Authors: {authors}\n  Abstract: {abstract}"
        )
    user = f"""The following excerpt is from the paper I am writing:
---
{selected_text[:4000]}
---

Based on the excerpt's topic, write the "Related Work" section content in LaTeX using the following papers.
You MUST follow this writing style strictly:

1. For each specific research paper (NOT surveys/reviews), introduce it with the pattern
   "<FirstAuthorSurname> et al.~\\cite{{key}} proposed/presented <work name or task>",
   varying the verb naturally (proposed / presented / developed / designed / investigated / introduced).
   Then describe in ONE or TWO concise sentences its main content, key innovation, and reported effect/result.
   Example style: "Chen et al.~\\cite{{chen2024x}} proposed a lightweight consensus protocol for edge
   networks, which reduces communication overhead by pruning redundant messages and achieves a 30\\% latency reduction."
2. For surveys or review papers, do NOT use the "et al. proposed" pattern; cite them generically instead,
   e.g. "Several surveys have systematically reviewed ...~\\cite{{key}}".
3. Group related papers into coherent paragraphs by theme/direction with short transitions between them.
   End with one or two sentences pointing out the gaps or limitations that my work addresses.
4. Cite ONLY with the given cite_keys. Never invent citations.

Available papers (cite_key, title, year, authors, abstract):
{chr(10).join(paper_blocks)}

{('Additional instructions: ' + instructions) if instructions else ''}

Output the LaTeX content only."""
    return [
        {"role": "system", "content": RELATED_WORK_SYSTEM},
        {"role": "user", "content": user},
    ]


EXTEND_TEMPLATES: dict[str, str] = {
    "system_model": (
        "Extend the following excerpt into a rigorous System Model section in LaTeX: "
        "define entities, notation and assumptions formally (use math environments where helpful), "
        "keep notation consistent with the excerpt. Output LaTeX only."
    ),
    "experiment": (
        "Extend the following excerpt into an Experiment/evaluation section in LaTeX: "
        "describe datasets/baselines/metrics, experimental setup and how results would be analyzed, "
        "using placeholder values where real numbers are not provided. Output LaTeX only."
    ),
    "method": (
        "Extend the following excerpt into a detailed methodology description in LaTeX: "
        "elaborate the approach step by step, add formulation details and justify design choices. "
        "Output LaTeX only."
    ),
    "general": (
        "Expand and improve the following LaTeX excerpt: enrich details, improve academic tone and "
        "coherence, keep all facts faithful to the original. Output LaTeX only."
    ),
}

EXTEND_LABELS = {
    "system_model": "系统模型",
    "experiment": "实验部分",
    "method": "方法描述",
    "general": "通用扩写",
}


def build_extend_prompt(selected_text: str, extend_type: str, instructions: str) -> list[dict]:
    template = EXTEND_TEMPLATES.get(extend_type, EXTEND_TEMPLATES["general"])
    user = f"Excerpt from my paper:\n---\n{selected_text[:4000]}\n---\n\n{template}"
    if instructions:
        user += f"\n\nAdditional instructions: {instructions}"
    return [
        {"role": "system", "content": RELATED_WORK_SYSTEM},
        {"role": "user", "content": user},
    ]

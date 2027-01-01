local internal_token = assert(os.getenv("DOCUMENTATION_INTERNAL_TOKEN"), "missing renderer token")
local theme = os.getenv("DOCUMENTATION_THEME") or "default"

local allowed_math_commands = {
  alpha = true, approx = true, bar = true, beta = true, cdot = true,
  cos = true, delta = true, div = true, epsilon = true, exp = true,
  frac = true, gamma = true, ge = true, geq = true, hat = true,
  infty = true, lambda = true, langle = true, le = true, left = true,
  leftarrow = true, leq = true, ln = true, log = true, mathbf = true,
  mathit = true, mathrm = true, max = true, min = true, mp = true,
  mu = true, ne = true, neq = true, omega = true, operatorname = true,
  overline = true, phi = true, pi = true, pm = true, prod = true,
  rangle = true, right = true, rightarrow = true, sigma = true,
  sin = true, sqrt = true, sum = true, tan = true, text = true,
  theta = true, times = true, to = true, underline = true, vec = true,
}

local callout_environments = {
  ["documentation-callout-note"] = "documentationnote",
  ["documentation-callout-tip"] = "documentationtip",
  ["documentation-callout-important"] = "documentationimportant",
  ["documentation-callout-warning"] = "documentationwarning",
  ["documentation-callout-caution"] = "documentationcaution",
  ["documentation-callout-planned"] = "documentationplanned",
}

local function has_class(element, expected)
  for _, class_name in ipairs(element.classes) do
    if class_name == expected then
      return true
    end
  end
  return false
end

-- A strikethrough is written with the theme header's \documentationstrike (a box per word) and
-- \documentationstrikespace (a ruled space), not soul's \st: \st fails on a link ("extra }") and drops a
-- word's last character beyond Latin-1 under XeTeX. A link keeps its target and gets its text struck.
-- The space stays inside the (ignored) argument of \documentationstrikespace, so a PDF bookmark built
-- from a struck heading still has its spaces.
local strike_open = pandoc.RawInline("latex", "\\documentationstrike{")
local strike_close = pandoc.RawInline("latex", "}")
local strike_space_open = pandoc.RawInline("latex", "\\documentationstrikespace{")

local strike_containers = {
  Cite = true, Emph = true, Link = true, SmallCaps = true, Span = true, Strong = true,
  Subscript = true, Superscript = true, Underline = true,
}

-- The LaTeX writer's own quote marks (without csquotes), struck like the words they enclose.
local strike_quote_marks = {
  DoubleQuote = { "``", "''" },
  SingleQuote = { "`", "'" },
}

local function strike_inlines(inlines)
  local out = pandoc.Inlines({})
  for _, inline in ipairs(inlines) do
    local kind = inline.t
    if kind == "Space" or kind == "SoftBreak" then
      out:insert(strike_space_open)
      out:insert(inline)
      out:insert(strike_close)
    elseif kind == "Str" or kind == "Code" or kind == "Math" then
      out:insert(strike_open)
      out:insert(inline)
      out:insert(strike_close)
    elseif kind == "Quoted" then
      local marks = strike_quote_marks[inline.quotetype] or strike_quote_marks.DoubleQuote
      local quoted = pandoc.Inlines({
        strike_open, pandoc.RawInline("latex", marks[1]), strike_close,
      })
      quoted:extend(strike_inlines(inline.content))
      quoted:extend({ strike_open, pandoc.RawInline("latex", marks[2]), strike_close })
      out:extend(quoted)
    elseif strike_containers[kind] then
      inline.content = strike_inlines(inline.content)
      out:insert(inline)
    else
      out:insert(inline)
    end
  end
  return out
end

function Strikeout(element)
  return strike_inlines(element.content)
end

function Math(element)
  if element.text:find("^^", 1, true) then
    error("Unsafe TeX math control sequence")
  end
  for command in element.text:gmatch("\\([%a@]+)") do
    if not allowed_math_commands[command] then
      error("Unsafe TeX math command: \\" .. command)
    end
  end
  local without_commands = element.text:gsub("\\[%a@]+", "")
  if without_commands:find("\\", 1, true) then
    error("Unsafe TeX math control sequence")
  end
  return nil
end

function Div(element)
  if element.attributes["data-documentation-token"] ~= internal_token then
    return nil
  end
  element.attributes["data-documentation-token"] = nil
  if has_class(element, "documentation-page-break") then
    return pandoc.RawBlock("latex", "\\newpage")
  end
  if has_class(element, "documentation-landscape") then
    local blocks = {pandoc.RawBlock("latex", "\\begin{landscape}")}
    for _, block in ipairs(element.content) do
      blocks[#blocks + 1] = block
    end
    blocks[#blocks + 1] = pandoc.RawBlock("latex", "\\end{landscape}")
    return blocks
  end
  for class_name, environment in pairs(callout_environments) do
    if has_class(element, class_name) then
      local blocks = {pandoc.RawBlock("latex", "\\begin{" .. environment .. "}")}
      for _, block in ipairs(element.content) do
        blocks[#blocks + 1] = block
      end
      blocks[#blocks + 1] = pandoc.RawBlock("latex", "\\end{" .. environment .. "}")
      return blocks
    end
  end
  return element
end

function Table(element)
  if theme ~= "esoul" then
    return nil
  end

  local has_explicit_width = false
  local column_lengths = {}
  for index, colspec in ipairs(element.colspecs) do
    if colspec[2] ~= nil and colspec[2] > 0 then
      has_explicit_width = true
    end
    column_lengths[index] = 8
  end

  local function measure_rows(rows)
    for _, row in ipairs(rows) do
      local column = 1
      for _, cell in ipairs(row.cells) do
        local span = cell.col_span or 1
        if span == 1 then
          local length = #pandoc.utils.stringify(cell.contents)
          column_lengths[column] = math.max(column_lengths[column] or 8, length)
        end
        column = column + span
      end
    end
  end

  if not has_explicit_width then
    measure_rows(element.head.rows)
    for _, body in ipairs(element.bodies) do
      measure_rows(body.head)
      measure_rows(body.body)
    end
    measure_rows(element.foot.rows)

    local total_weight = 0
    local weights = {}
    for index, length in ipairs(column_lengths) do
      weights[index] = math.sqrt(length)
      total_weight = total_weight + weights[index]
    end
    for index, colspec in ipairs(element.colspecs) do
      element.colspecs[index] = {colspec[1], weights[index] / total_weight}
    end
  end

  for _, row in ipairs(element.head.rows) do
    for _, cell in ipairs(row.cells) do
      if #cell.contents > 0 then
        local first_block = cell.contents[1]
        if first_block.t == "Plain" or first_block.t == "Para" then
          table.insert(
            first_block.content,
            1,
            pandoc.RawInline("latex", "\\color{documentationaccent}\\bfseries ")
          )
        end
      end
    end
  end
  return element
end

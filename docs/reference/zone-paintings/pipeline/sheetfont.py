"""A 5×7 bitmap font for contact-sheet labels (no imaging library on hand).

Upper case only: lower-case text is drawn in capitals. A character with no
glyph draws as `?`, so a label never silently loses a letter.
"""

GLYPHS = {
    'A': ' ### ,#   #,#   #,#####,#   #,#   #,#   #',
    'B': '#### ,#   #,#   #,#### ,#   #,#   #,#### ',
    'C': ' ### ,#   #,#    ,#    ,#    ,#   #, ### ',
    'D': '#### ,#   #,#   #,#   #,#   #,#   #,#### ',
    'E': '#####,#    ,#    ,#### ,#    ,#    ,#####',
    'F': '#####,#    ,#    ,#### ,#    ,#    ,#    ',
    'G': ' ### ,#   #,#    ,# ###,#   #,#   #, ####',
    'H': '#   #,#   #,#   #,#####,#   #,#   #,#   #',
    'I': ' ### ,  #  ,  #  ,  #  ,  #  ,  #  , ### ',
    'J': '  ###,   # ,   # ,   # ,   # ,#  # , ##  ',
    'K': '#   #,#  # ,# #  ,##   ,# #  ,#  # ,#   #',
    'L': '#    ,#    ,#    ,#    ,#    ,#    ,#####',
    'M': '#   #,## ##,# # #,# # #,#   #,#   #,#   #',
    'N': '#   #,#   #,##  #,# # #,#  ##,#   #,#   #',
    'O': ' ### ,#   #,#   #,#   #,#   #,#   #, ### ',
    'P': '#### ,#   #,#   #,#### ,#    ,#    ,#    ',
    'Q': ' ### ,#   #,#   #,#   #,# # #,#  # , ## #',
    'R': '#### ,#   #,#   #,#### ,# #  ,#  # ,#   #',
    'S': ' ####,#    ,#    , ### ,    #,    #,#### ',
    'T': '#####,  #  ,  #  ,  #  ,  #  ,  #  ,  #  ',
    'U': '#   #,#   #,#   #,#   #,#   #,#   #, ### ',
    'V': '#   #,#   #,#   #,#   #,#   #, # # ,  #  ',
    'W': '#   #,#   #,#   #,# # #,# # #,# # #, # # ',
    'X': '#   #,#   #, # # ,  #  , # # ,#   #,#   #',
    'Y': '#   #,#   #, # # ,  #  ,  #  ,  #  ,  #  ',
    'Z': '#####,    #,   # ,  #  , #   ,#    ,#####',
    '0': ' ### ,#   #,#  ##,# # #,##  #,#   #, ### ',
    '1': '  #  , ##  ,  #  ,  #  ,  #  ,  #  , ### ',
    '2': ' ### ,#   #,    #,   # ,  #  , #   ,#####',
    '3': '#####,   # ,  #  ,   # ,    #,#   #, ### ',
    '4': '   # ,  ## , # # ,#  # ,#####,   # ,   # ',
    '5': '#####,#    ,#### ,    #,    #,#   #, ### ',
    '6': '  ## , #   ,#    ,#### ,#   #,#   #, ### ',
    '7': '#####,    #,   # ,  #  , #   , #   , #   ',
    '8': ' ### ,#   #,#   #, ### ,#   #,#   #, ### ',
    '9': ' ### ,#   #,#   #, ####,    #,   # , ##  ',
    ' ': '     ,     ,     ,     ,     ,     ,     ',
    '.': '     ,     ,     ,     ,     , ##  , ##  ',
    ',': '     ,     ,     ,     , ##  ,  #  , #   ',
    '-': '     ,     ,     ,#####,     ,     ,     ',
    '(': '   # ,  #  , #   , #   , #   ,  #  ,   # ',
    ')': ' #   ,  #  ,   # ,   # ,   # ,  #  , #   ',
    "'": '  #  ,  #  , #   ,     ,     ,     ,     ',
    '/': '    #,    #,   # ,  #  , #   ,#    ,#    ',
    ':': '     , ##  , ##  ,     , ##  , ##  ,     ',
    '=': '     ,     ,#####,     ,#####,     ,     ',
    '&': ' ##  ,#  # ,# #  , #   ,# # #,#  # , ## #',
    '!': '  #  ,  #  ,  #  ,  #  ,  #  ,     ,  #  ',
    '?': ' ### ,#   #,    #,   # ,  #  ,     ,  #  ',
    'É': '   # ,#####,#    ,#### ,#    ,#    ,#####',
}
ACCENTS = str.maketrans({'é': 'É', 'è': 'E', 'á': 'A', 'à': 'A', 'ó': 'O', 'ú': 'U', 'í': 'I', '×': 'X', '·': '-'})

GLYPH_W, GLYPH_H, ADVANCE = 5, 7, 6


def text_width(text, scale=1):
    return len(text) * ADVANCE * scale


def draw(img, x, y, text, colour, scale=1, max_width=None):
    """Draw `text` onto an RGBA `pngio.Image`, clipped to `max_width` px."""
    text = text.translate(ACCENTS).upper()
    if max_width is not None:
        fit = max(0, max_width // (ADVANCE * scale))
        if len(text) > fit:
            text = text[:max(0, fit - 1)] + '.'
    px = bytes(colour)
    for n, ch in enumerate(text):
        rows = GLYPHS.get(ch, GLYPHS['?']).split(',')
        for gy, row in enumerate(rows):
            for gx, bit in enumerate(row):
                if bit != '#':
                    continue
                for sy in range(scale):
                    for sx in range(scale):
                        X = x + (n * ADVANCE + gx) * scale + sx
                        Y = y + gy * scale + sy
                        if 0 <= X < img.width and 0 <= Y < img.height:
                            o = (Y * img.width + X) * 4
                            img.rgba[o:o + 4] = px

package model

type ReadingAnchor struct {
	BlockID    string  `json:"blockId"`
	TextOffset int     `json:"textOffset"`
	Offset     float64 `json:"offset"`
	Quote      string  `json:"quote"`
}

type ImageReference struct {
	ID     string `json:"id"`
	URL    string `json:"url"`
	Alt    string `json:"alt"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
	Cached bool   `json:"cached"`
}

type CachedImage struct {
	ID     string `json:"id"`
	MIME   string `json:"mime"`
	Data   []byte `json:"data"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
}

type ReadingState struct {
	Saved            bool           `json:"saved"`
	Read             bool           `json:"read"`
	Progress         float64        `json:"progress"`
	Note             string         `json:"note"`
	OpenedAt         string         `json:"openedAt"`
	PositionRevision string         `json:"positionRevision"`
	Anchor           *ReadingAnchor `json:"anchor"`
}

type Article struct {
	ID             string           `json:"id"`
	SourceID       string           `json:"sourceId"`
	Title          string           `json:"title"`
	URL            string           `json:"url"`
	Author         string           `json:"author"`
	PublishedAt    string           `json:"publishedAt"`
	DiscoveredAt   string           `json:"discoveredAt"`
	Excerpt        string           `json:"excerpt"`
	HTML           string           `json:"html,omitempty"`
	Text           string           `json:"-"`
	ContentKind    string           `json:"contentKind"`
	Revision       string           `json:"revision"`
	CharacterCount int              `json:"characterCount"`
	State          ReadingState     `json:"state"`
	Images         []ImageReference `json:"images,omitempty"`
}

type Source struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Description   string `json:"description"`
	Homepage      string `json:"homepage"`
	FeedURL       string `json:"feedUrl"`
	ShortName     string `json:"shortName"`
	Format        string `json:"format"`
	Category      string `json:"category"`
	ContentNote   string `json:"contentNote"`
	NaiveTimeZone string `json:"-"` // Only explicitly reviewed feeds may supply timezone-less dates.
	LastAttempt   string `json:"lastAttempt"`
	LastSuccess   string `json:"lastSuccess"`
	Error         string `json:"error"`
	ArticleCount  int    `json:"articleCount"`
	ETag          string `json:"-"`
	LastModified  string `json:"-"`
}

type ReadingPatch struct {
	Saved            *bool          `json:"saved,omitempty"`
	Read             *bool          `json:"read,omitempty"`
	Progress         *float64       `json:"progress,omitempty"`
	PositionRevision *string        `json:"positionRevision,omitempty"`
	Note             *string        `json:"note,omitempty"`
	Opened           *bool          `json:"opened,omitempty"`
	Anchor           *ReadingAnchor `json:"anchor,omitempty"`
}

type Snapshot struct {
	Articles      []Article `json:"articles"`
	Sources       []Source  `json:"sources"`
	LastArticleID string    `json:"lastArticleId"`
}

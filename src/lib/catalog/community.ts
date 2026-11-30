/** A review written on Letterboxd, as the film page shows it. */
export interface CommunityReview {
	/** Username of the reviewer on Letterboxd. */
	username: string;
	displayName: string;
	/** Rating from 1 to 10, `null` without one. */
	rating: number | null;
	/** Picture of the reviewer on the image host of Letterboxd, `null` without one. */
	avatar: string | null;
	likes: number;
	/** Comments under the review. */
	comments: number;
	text: string;
	spoilers: boolean;
	/** Address of the review on Letterboxd. */
	url: string;
}

/** What Letterboxd members think of a film. */
export interface Community {
	/** Address of the film on Letterboxd. */
	url: string;
	/** Weighted average rating from 1 to 10, `null` when there are too few ratings. */
	average: number | null;
	/** Ratings given for each rating from 1 to 10. */
	ratings: number[];
	popular: CommunityReview[];
	recent: CommunityReview[];
}

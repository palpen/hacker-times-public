// The fragment targets the discussion after the server refreshes this thread.
export const threadPath = (storyId, commentId) => `/story/${storyId}?thread=${commentId}#comments`;

/** Answers YouTube's title lookup without a network. */
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith('https://www.youtube.com/oembed')) return Response.json({ title: 'Slow Comet', author_name: 'The Long Meridian' });
  return real(input, init);
};

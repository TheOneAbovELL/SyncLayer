// One serverless instance for vercel.test.ts: loads the Vercel entry and listens, as the platform would.
const { default: server } = await import('../src/vercel.js');
server.listen(Number(process.env.PORT), () => process.stdout.write('instance-ready\n'));
export {};

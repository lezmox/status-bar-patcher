@echo off
rem Restores Orca's original files without opening Orca. Needs Node.js 22.18 or newer.
node --input-type=module -e "const { remove } = await import(process.argv[1]); remove(); console.log('Original files restored. Start Orca again.')" "file:///%~dp0src/patch.ts"
pause

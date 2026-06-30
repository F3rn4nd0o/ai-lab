#!/bin/bash
echo "Running startup commands"

npx prisma generate
npx prisma migrate deploy
node ./build/server.js

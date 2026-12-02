# Reuse the verified dependency image on the FORU VPS; no external network needed.
FROM foru-team-hub:wa-tests-20261201
WORKDIR /verify
COPY . .
RUN npm run db:generate -w @foru/api
CMD ["npm","test"]

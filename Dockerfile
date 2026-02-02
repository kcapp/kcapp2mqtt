# Create our build image
# Must be node-18, ref https://github.com/docker/build-push-action/issues/1071
FROM node:18-alpine AS build_image

# Add git
RUN apk update && apk add --no-cache git

# Create kcapp source directory
WORKDIR /usr/src/kcapp

# Install app dependencies
COPY package.json ./
RUN npm install --omit=dev

# Bundle app source
COPY . .

# Create actual image
FROM node:22-alpine

WORKDIR /usr/src/kcapp

# Copy required files from build image
COPY --from=build_image /usr/src/kcapp /usr/src/kcapp

EXPOSE 3000
CMD [ "npm", "run", "docker" ]